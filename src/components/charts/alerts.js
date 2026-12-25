// Email alerts for the chart page: the bell under the Trade signal card. A member turns
// alerts on for the open ticker and their current trading role; a scheduled job emails
// them when that ladder turns into a Buy signal or a warning (and, if they tick the box, when
// a setup starts forming). Rows live in public.alerts, limited to their owner by RLS.
import { createClient } from '@/lib/supabase/client';

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, plain: boolean, roleName: (id: string) => string, onChange: () => void }} ctx plain: say what
 *   the price did and not what to do, where members write their own plans. onChange runs when state() may have changed
 */
export function mountAlerts(box, ctx) {
  const { esc, on, roleName } = ctx;
  const db = createClient();
  let rows = [], loaded = false, broken = false, busy = false, msg = '', disposed = false;
  let sym = '', role = '', allowed = true, pos = null;

  const mine = () => rows.find(r => r.symbol === sym && r.role === role) || null;

  function friendly(err) {
    const code = err?.code || '';
    if (code === '23505') return 'That alert already exists.';
    if (code === '42P01' || code === 'PGRST205') return 'Alerts are not set up yet: run the alerts migration in Supabase.';
    if (/100 alerts/.test(err?.message || '')) return 'You can keep up to 100 alerts.';
    return 'Could not save that change. Try again.';
  }

  async function load() {
    const { data, error } = await db.from('alerts').select('id, symbol, role, notify_forming, enabled');
    if (disposed) return;
    loaded = true;
    if (error) { broken = true; msg = friendly(error); }
    else rows = data || [];
    paint();
  }

  async function act(fn) {
    busy = true; msg = ''; paint();
    const { data, error } = await fn();
    busy = false;
    if (disposed) return;
    if (error) msg = friendly(error);
    else if (data) { const i = rows.findIndex(r => r.id === data.id); if (i >= 0) rows[i] = data; else rows.push(data); }
    paint();
  }
  const cols = 'id, symbol, role, notify_forming, enabled';

  const paint = () => { draw(); ctx.onChange(); };
  function draw() {
    if (!loaded) { box.innerHTML = ''; return; }
    if (broken) { box.innerHTML = `<p class="d">${esc(msg)}</p>`; return; }
    if (!allowed || !sym) { box.innerHTML = '<p class="d">Email alerts work for US stocks and ETFs, not imported files.</p>'; return; }
    const a = mine(), r = esc(roleName(role)), dis = busy ? 'disabled' : '';
    let h = '';
    if (a && a.enabled) {
      h += `<p class="on"><span aria-hidden="true">🔔</span> Email alerts on for <b>${esc(sym)}</b> · ${r}. <button type="button" data-a="off" ${dis}>Turn off</button></p>`
        + `<label class="chk"><input type="checkbox" data-a="forming" ${a.notify_forming ? 'checked' : ''} ${dis}> Also email me when it gets close</label>`;
    } else {
      h += `<p><button type="button" data-a="on" ${dis}><span aria-hidden="true">🔔</span> ${ctx.plain ? 'Email me when it turns' : 'Email me when it is time to act'}</button></p>`
        + `<p class="d">You get an email when ${ctx.plain ? `${esc(sym)} starts another step up or down` : pos?.owns ? `${esc(sym)} gets a warning, or it is time to take some profit or add more` : pos ? `${esc(sym)} turns into a buy signal` : `${esc(sym)} turns into a buy signal or a warning`} (${r}).</p>`;
    }
    const others = rows.filter(x => x.symbol === sym && x.role !== role && x.enabled).map(x => roleName(x.role));
    if (others.length) h += `<p class="d">Also on for ${esc(sym)} with: ${others.map(esc).join(', ')}.</p>`;
    h += '<p class="d"><a href="/account#alerts">All your alerts</a></p>';
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    box.innerHTML = h;
  }

  const turnOn = () => { const a = mine();
    return act(() => a ? db.from('alerts').update({ enabled: true }).eq('id', a.id).select(cols).single() : db.from('alerts').insert({ symbol: sym, role }).select(cols).single()); };
  on(box, 'click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled || busy) return;
    const a = mine();
    if (b.dataset.a === 'on') turnOn();
    else if (b.dataset.a === 'off' && a) act(() => db.from('alerts').update({ enabled: false }).eq('id', a.id).select(cols).single());
  });
  on(box, 'change', e => {
    const a = mine();
    if (e.target.dataset.a === 'forming' && a) act(() => db.from('alerts').update({ notify_forming: e.target.checked }).eq('id', a.id).select(cols).single());
  });

  paint(); load();
  return {
    /** can: alerts work for this stock; on: this one is switched on for this holding time. */
    state: () => ({ can: loaded && !broken && allowed && !!sym, on: !!mine()?.enabled, busy }),
    /** Switches the alert on; false when that did not work. */
    async turnOn() { if (!busy) await turnOn(); return !!mine()?.enabled; },
    setCurrent(s, r, ok = true) {
      if (s === sym && r === role && ok === allowed) return;
      sym = s; role = r; allowed = ok; msg = ''; paint();
    },
    /** The member's answer to "Do you own this stock?", which the emails follow too. */
    setPosition(p) { if (p?.owns === pos?.owns) return; pos = p; paint(); },
    dispose() { disposed = true; },
  };
}
