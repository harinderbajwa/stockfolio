// Numbered badges on the chart, tied to the candle they are about. The library's own markers print on top of each
// other when candles are close together, so these move up or down until each number can be read.
// A series primitive for lightweight-charts: main.attachPrimitive(mountBadges(...)).

const R = 9, GAP = 3, AWAY = 14; // sizes in pixels: a badge, the space between two, and how far the first one is from its candle

/**
 * @typedef {{ time: any, price: number, up: boolean, text: string, on: boolean }} Badge up: below its candle, else above it. on: the one picked
 * @param {{ up: string, down: string, bg: string, font: string }} look
 */
export function mountBadges(look) {
  let chart = null, series = null, redraw = () => {}, /** @type {Badge[]} */ list = [], /** @type {{ time: any, price: number, up: boolean }[]} */ arrows = [];

  /** Where each badge goes: `y0` is the candle, `y` the middle of the badge. */
  function places(height) {
    const out = [], top = R + 1, bottom = height - R - 1;
    // the library's arrows with a word beside them, which a badge must not cover
    const words = arrows.map(a => ({ x: chart.timeScale().timeToCoordinate(a.time), y: series.priceToCoordinate(a.price) + (a.up ? 22 : -22) })).filter(w => w.x != null);
    for (const b of list) {
      const x = chart.timeScale().timeToCoordinate(b.time), y0 = series.priceToCoordinate(b.price);
      if (x == null || y0 == null) continue;
      const step = b.up ? 1 : -1;
      let y = y0 + step * (AWAY + R);
      const taken = p => Math.abs(p.x - x) < 2 * R + GAP && Math.abs(p.y - y) < 2 * R + GAP;
      const free = () => !out.some(taken) && !words.some(w => Math.abs(w.x - x) < 36 + R && Math.abs(w.y - y) < 16 + R);
      while (!free() && y >= top && y <= bottom) y += step;
      if (y < top || y > bottom) { y = Math.max(top, Math.min(bottom, y)); while (!free() && y > top && y < bottom + 1) y -= step; } // no room left: back towards the candle
      out.push({ ...b, x, y0: y0 + step * 3, y });
    }
    return out;
  }
  const renderer = {
    draw: target => target.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
      const all = places(mediaSize.height);
      for (const b of all) { c.beginPath(); c.moveTo(b.x, b.y0); c.lineTo(b.x, b.y); c.strokeStyle = b.up ? look.up : look.down; c.lineWidth = 1; c.stroke(); }
      c.font = `600 12px ${look.font}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const b of all) {
        const color = b.up ? look.up : look.down;
        c.beginPath(); c.arc(b.x, b.y, R, 0, 2 * Math.PI);
        c.fillStyle = b.on ? color : look.bg; c.fill();
        c.strokeStyle = color; c.lineWidth = 1.5; c.stroke();
        c.fillStyle = b.on ? look.bg : color; c.fillText(b.text, b.x, b.y + 0.5);
      }
    }),
  };
  const views = [{ zOrder: () => 'top', renderer: () => renderer }];
  return {
    attached(p) { chart = p.chart; series = p.series; redraw = p.requestUpdate; },
    detached() { chart = series = null; redraw = () => {}; },
    paneViews: () => views,
    /** @param {Badge[]} next the strongest first: it stays closest to its candle
     *  @param {{ time: any, price: number, up: boolean }[]} [keepOff] arrows with words on the same chart */
    set(next, keepOff = []) { list = next; arrows = keepOff; redraw(); },
  };
}
