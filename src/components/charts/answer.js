// The coloured band on top of /charts in the "answer on top" layout: what to do with this stock, in one
// title and one or two sentences, the few things they can do next, and where the prices to act on lie.
// The words and prices come from chart-engine.js; this file only draws them.

/**
 * @typedef {{ label: string, value: string, note: string, odds: string, cls: string, at: number }} Mark a price to act on
 * @typedef {{ do: string, label: string, on?: boolean, busy?: boolean }} Act
 */

/** Moves labels apart just enough that none overlap, keeping their order and staying on the line. All in percent of its width. */
function spread(centers, width) {
  const groups = [];
  centers.forEach((c, i) => {
    groups.push({ sum: c - i * width, n: 1 });
    while (groups.length > 1 && groups.at(-2).sum / groups.at(-2).n > groups.at(-1).sum / groups.at(-1).n) { const g = groups.pop(); groups.at(-1).sum += g.sum; groups.at(-1).n += g.n; }
  });
  const max = 100 - width / 2 - (centers.length - 1) * width;
  return groups.flatMap(g => Array(g.n).fill(Math.min(max, Math.max(width / 2, g.sum / g.n)))).map((y, i) => y + i * width);
}

const NEAR = 23, NEXT = 19; // pixels between the middles of touching balls: a small one and the big one, and two small ones

/** Where each small ball goes. It lies at its true place, or right beside the ball it would otherwise cover. */
function places(marks, now, at) {
  const out = [];
  const below = marks.map((m, i) => i).filter(i => marks[i].at < now).reverse(), above = marks.map((m, i) => i).filter(i => marks[i].at >= now);
  for (const [side, fn, sign] of [[below, 'min', '-'], [above, 'max', '+']])
    side.forEach((i, k) => { out[i] = `${fn}(${at(marks[i].at).toFixed(1)}%, ${k ? out[side[k - 1]] : at(now).toFixed(1) + '%'} ${sign} ${k ? NEXT : NEAR}px)`; });
  return out;
}

/** Where the likely prices, today's price and the prices to act on lie on one line: a big ball for the price now, and a small
 *  ball with a triangle under it for each price to act on, with its words below. */
function ruler({ now, nowText, marks, range, ahead, money }) {
  if (!range && !marks.length) return '';
  const all = [now, ...marks.map(m => m.at), ...(range ? [range.low, range.high] : [])], lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const at = v => 4 + (v - lo) / span * 92, per = v => v.toFixed(1) + '%';
  const top = [range && { label: 'Likely low', value: money(range.low), at: range.low }, { label: 'Price now', value: nowText, at: now, cls: 'here' }, range && { label: 'Likely high', value: money(range.high), at: range.high }].filter(Boolean);
  const topWidth = 26, topAt = spread(top.map(t => at(t.at)), topWidth);
  const ball = places(marks, now, at), width = [0, 50, 40, 30][marks.length] ?? 100 / marks.length, words = spread(marks.map(m => at(m.at)), width);
  // One price on each side, close together: the words run outward from their balls, so each stays right under its own.
  const [a, b] = marks, apart = marks.length === 2 && a.at < now && b.at >= now && at(b.at) - at(a.at) < width && at(a.at) >= 34 && at(b.at) <= 66;
  // Words that start or end under their ball: those two, and the words of a ball at an end of the line. All others are centered.
  const side = i => apart ? i ? 'right' : 'left' : at(marks[i].at) < 10 ? 'right' : at(marks[i].at) > 90 ? 'left' : '';
  const box = i => side(i) === 'right' ? `margin-left:calc(${ball[i]} - 7px)${apart ? '' : `;width:${per(width - 4)}`}` : side(i) === 'left' ? apart ? `width:calc(${ball[i]} + 7px)` : `margin-left:calc(${ball[i]} + 7px - ${per(width - 4)});width:${per(width - 4)}`
    : `margin-left:${per(words[i] - width / 2)};width:${per(width)}`;
  return '<div class="ruler">' + (range ? `<p class="key"><b>Likely low and high:</b> how far it usually moves in ${range.name}, right about 8 times in 10.</p>` : '')
    + `<div class="ends">${top.map((t, i) => `<p class="${t.cls || ''}" style="left:${per(topAt[i])};width:${topWidth}%"><span>${t.label}</span> <b>${t.value}</b></p>`).join('')}</div>`
    + `<div class="track" aria-hidden="true">${range ? `<i class="span" style="left:${per(at(range.low))};width:${per(at(range.high) - at(range.low))}"></i>` : ''}`
    + `<b class="ball" style="left:${per(at(now))}"></b>${marks.map((m, i) => `<span class="spot ${m.at < now ? 'fall' : 'rise'}" style="left:${ball[i]}"><b class="ball"></b></span>`).join('')}</div>`
    + (marks.length ? `<dl>${marks.map((m, i) => `<div class="${side(i)}" style="${box(i)}"><dt>${m.label}</dt><dd><b>${m.value}</b>${m.note ? ` <span>${m.note}</span>` : ''}</dd>${m.odds ? `<dd class="odds">${m.odds}</dd>` : ''}</div>`).join('')}</dl>`
      // the two look ahead over different periods, so each says its own
      + `<p class="key balls">${marks.length > 1 ? '<b>Small balls:</b> price levels' : '<b>Small ball:</b> a price level'} from its chart.${ahead ? ` The chance${marks.filter(m => m.odds).length > 1 ? 's look' : ' looks'} ahead ${ahead}.` : ''}</p>` : '')
    + '</div>';
}

/**
 * @param {{ sym: string, icon: string, hold: string, title: string, tip: { means: string, todo: string } | null, lines: string[], warn: string,
 *   acts: Act[], own: boolean, now: number, nowText: string, marks: Mark[], range: { low: number, high: number, name: string } | null, ahead: string, money: (v: number) => string }} x
 *   range.name: how far ahead the likely prices look; ahead: how far the chances look, empty without any. All texts are ready for HTML
 */
export function answerHtml(x) {
  const tip = x.tip ? `<button type="button" class="ask" data-ask aria-expanded="false" aria-label="What does this mean?"><span aria-hidden="true">?</span></button><div class="tipbox" role="status"><p><b>What it means</b>${x.tip.means}</p><p><b>What you can do</b>${x.tip.todo}</p></div>` : '';
  return '<div class="what">'
    + `<p class="for">If you hold for: ${x.hold}</p><div class="title"><h1><span class="ic" aria-hidden="true">${x.icon}</span><span><span class="sr-only">${x.sym}: </span>${x.title}</span></h1>${tip}</div>`
    + `<p class="sum">${x.lines.filter(Boolean).join(' ')}</p>`
    + (x.warn ? `<p class="warnline">${x.warn}</p>` : '')
    + `<div class="acts">${x.acts.map((a, i) => `<button type="button" data-do="${a.do}" class="${i ? '' : 'solid'}"${a.busy ? ' disabled' : ''}>${a.label}</button>`).join('')}</div>`
    + (x.own ? `<div class="ownq"><span>Do you own ${x.sym}?</span><button type="button" data-do="own-no">No</button><button type="button" data-do="own-yes">Yes</button><small>Your answer makes the advice fit you.</small></div>` : '')
    + '</div>' + ruler(x);
}
