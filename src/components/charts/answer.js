// The coloured band on top of /charts in the "answer on top" layout: what to do with this stock, in one
// title and one or two sentences, the few things they can do next, and where the prices to act on lie.
// The words and prices come from chart-engine.js; this file only draws them.

/**
 * @typedef {{ label: string, value: string, note: string, odds: string, cls: string, at: number }} Mark a price to act on
 * @typedef {{ do: string, label: string, on?: boolean, busy?: boolean }} Act
 */

/** Where the likely prices, today's price and the prices to act on lie on one line. */
function ruler({ now, nowText, marks, range, money }) {
  if (!range && !marks.length) return '';
  const all = [now, ...marks.map(m => m.at), ...(range ? [range.low, range.high] : [])], lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const at = v => (4 + (v - lo) / span * 92).toFixed(1) + '%';
  const track = `<div class="track" aria-hidden="true">${range ? `<i class="span" style="left:${at(range.low)};width:${((range.high - range.low) / span * 92).toFixed(1)}%"></i>` : ''}`
    + marks.map(m => `<i class="tick" style="left:${at(m.at)}"></i>`).join('') + `<b class="ball" style="left:${at(now)}"></b></div>`;
  return '<div class="ruler">' + (range ? `<p class="reach"><span>Likely ${range.name}</span> <b>${money(range.low)} to ${money(range.high)}</b><small>right about 8 times in 10</small></p>` : '')
    + track + `<dl>${marks.map(m => `<div><dt>${m.label}</dt><dd><b>${m.value}</b>${m.note ? ` <span>${m.note}</span>` : ''}</dd>${m.odds ? `<dd class="odds">${m.odds}</dd>` : ''}</div>`).join('')}`
    + `<div class="here"><dt>The ball is now</dt><dd><b>${nowText}</b></dd></div></dl></div>`;
}

/**
 * @param {{ sym: string, icon: string, hold: string, title: string, tip: { means: string, todo: string } | null, lines: string[], warn: string,
 *   acts: Act[], own: boolean, now: number, nowText: string, marks: Mark[], range: { low: number, high: number, name: string } | null, money: (v: number) => string }} x
 *   all texts are ready for HTML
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
