// Help with the journal's questions: common answers to tap for somebody who does not know what to write. A tap writes
// a plain sentence that they can change. The lists are the same for everyone. They depend on what is asked about (a
// company, a fund or a coin) and on whether the member owns it, never on its price, our research or the member's money.
// The unflattering reasons are in the list too, and no answer is called better than another. No AI.
// Pure, so tests/journal.test.mjs can check it.

/** @typedef {'company' | 'fund' | 'coin'} What */
/** @typedef {{ id: string, chip: string, own: string | null, want: string | null, more: string, for: What[] }} Reason own, want: the sentence for a stock they own, and for one they do not. more: a question that helps them say more */

/** @type {Reason[]} */
export const REASONS = [
  { id: 'growth', chip: 'Its sales are growing', own: 'Its sales are growing.', want: 'Its sales are growing.', more: 'How fast do they need to grow, and for how long?', for: ['company'] },
  { id: 'product', chip: 'I like what it makes', own: 'I like what it makes.', want: 'I like what it makes.', more: 'Why do others choose it too?', for: ['company'] },
  { id: 'dividend', chip: 'It pays a dividend', own: 'It pays a dividend.', want: 'It pays a dividend.', more: 'Do you count on the amount, or on it growing?', for: ['company', 'fund'] },
  { id: 'spread', chip: 'It spreads my money', own: 'It spreads my money over many companies.', want: 'It spreads my money over many companies.', more: 'What should it cover that you don’t have yet?', for: ['fund'] },
  { id: 'price', chip: 'The price looked low', own: 'The price looked low to me.', want: 'The price looks low to me.', more: 'Low next to what: its past price, its profit, or others like it?', for: ['company', 'fund', 'coin'] },
  { id: 'future', chip: 'I believe in its future', own: 'I believe in the future of its industry.', want: 'I believe in the future of its industry.', more: 'What has to happen, and by when?', for: ['company', 'fund'] },
  { id: 'future', chip: 'I believe in its future', own: 'I believe more people will use it.', want: 'I believe more people will use it.', more: 'What has to happen, and by when?', for: ['coin'] },
  { id: 'tip', chip: 'Someone told me about it', own: 'Someone told me about it.', want: 'Someone told me about it.', more: 'What was their reason, and do you share it?', for: ['company', 'fund', 'coin'] },
  { id: 'job', chip: 'I got it through my job', own: 'I got it through my job.', want: null, more: 'Is there another reason you keep it?', for: ['company'] },
  { id: 'back', chip: 'I’m waiting to get back to what I paid', own: 'I’m waiting to get back to what I paid.', want: null, more: 'What was your first reason?', for: ['company', 'fund', 'coin'] },
  { id: 'forgot', chip: 'I don’t remember', own: 'I don’t remember why.', want: null, more: 'What is your reason today?', for: ['company', 'fund', 'coin'] },
];

/** The place for a number of their own. A question that still has it is not saved. */
export const BLANK = '__';
/** What its reports can show, and the reasons each one goes with. */
export const QUESTIONS = [
  { chip: 'Sales growth', text: `Did sales grow at least ${BLANK}% on a year ago?`, goes: ['growth', 'product'], now: true },
  { chip: 'Profit', text: 'Did it earn more than a year ago?', goes: ['price'] },
  { chip: 'Demand', text: 'Does it say that demand is still growing?', goes: ['future'] },
  { chip: 'Dividend', text: 'Did it keep or raise the dividend?', goes: ['dividend'] },
  { chip: 'Debt', text: 'Does it owe less than a year ago?', goes: [] },
];

/** What we can watch, in words for somebody who sees it for the first time, and the reasons each one goes with. */
export const SIGNS = [
  { kind: 'below', chip: 'The price falls to a level I pick', goes: [] },
  { kind: 'above', chip: 'The price rises to a level I pick', goes: ['back'] },
  { kind: 'sales', chip: 'Sales grow too slowly', goes: ['growth', 'product', 'future'] },
  { kind: 'letter', chip: 'Our company letter gets weaker', goes: ['price', 'dividend'] },
  { kind: 'boss', chip: 'A director or top manager changes', goes: [] },
];

export const LATER = [{ chip: 'In 3 months', months: 3 }, { chip: 'In 6 months', months: 6 }, { chip: 'In a year', months: 12 }];

/** @param {What} what @param {boolean} owns */
export const reasonsFor = (what, owns) => REASONS.flatMap(r => { const text = owns ? r.own : r.want; return text && r.for.includes(what) ? [{ id: r.id, chip: owns || r.id !== 'price' ? r.chip : 'The price looks low', text, more: r.more }] : []; });

/** The reason a text starts from, also after they wrote more. Null for words of their own. @param {string} why */
export const startedFrom = why => REASONS.find(r => [r.own, r.want].some(t => t && why.trim().startsWith(t))) ?? null;

/** A tap may replace what stands there only when nobody wrote it: an empty box, or a sentence of ours without a change. @param {string} now @param {string[]} ours */
export const untouched = (now, ours) => !now.trim() || ours.includes(now.trim());

/** What goes with their own first tap comes first. The rest stays, in the same order. @template {{ goes: string[] }} T @param {T[]} list @param {string} why @returns {T[]} */
export function inOrder(list, why) {
  const id = startedFrom(why)?.id;
  return id ? [...list.filter(x => x.goes.includes(id)), ...list.filter(x => !x.goes.includes(id))] : list;
}

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The same day some months on, or the last day of a shorter month. @param {number} months @param {Date} from */
export function monthsOn(months, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth() + months, 1, 12);
  d.setDate(Math.min(from.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return iso(d);
}
/** @param {string} day */
export const dayAfter = day => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + 1); return iso(d); };
