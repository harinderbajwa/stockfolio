// What a piece of news is about, whether it is good or bad news for the company, and how much it weighs, for the
// pictures in "This week" on Charts. Good or bad comes from the AI that reads the headlines (src/lib/news-ai) or, without
// it, from the words below. The weight comes from the kind of news and how many outlets had it: it never says how much
// the price moved because of it. Pure functions, no I/O.

/** Kinds of news about a company: id, name of two or three words, weight. The ids of TOPICS in stories.js are among them. */
export const KINDS = {
  drug: ['Drug trial or approval', 5], recall: ['Recall or safety', 5], deal: ['Takeover or sale', 5], results: ['Earnings', 5], breach: ['Cyberattack or outage', 4], court: ['Court case', 4],
  rules: ['Government rules', 4], people: ['Change at the top', 4], jobs: ['Job cuts', 4], rival: ['A rival', 4], prices: ['Prices and demand', 4], money: ['Buyback, dividend', 3], rating: ['Analysts’ view', 3],
  order: ['Order or partner', 3], product: ['New product', 2], insider: ['Managers’ shares', 2], other: ['Other news', 2], filing: ['SEC filing', 2],
};
/** @typedef {'good' | 'bad' | 'unclear'} Side */
/** @param {number} n @returns {number} what `n` outlets add */
const spread = n => 1 + 0.5 * (Math.min(Math.max(n, 1), 5) - 1);
/** 1 to 3, the size of its circle. @param {number} weight */
export const sizeOf = weight => weight >= 8 ? 3 : weight >= 4 ? 2 : 1;
/** @param {string} kind @param {number} outlets */
export const weightOf = (kind, outlets) => (KINDS[kind]?.[1] ?? 2) * spread(outlets);

const GOOD = /\b(beats?|tops|topped|raises|raised|boosts?|upgrad(e|es|ed)|approv(al|es|ed)|wins?|won|awarded|secures?|surg(e|es|ed)|soar(s|ed)?|jump(s|ed)?|rall(y|ies|ied)|gains?|rises?|climbs?|strong(er)?|positive|meets? (its )?(primary )?endpoint|breakthrough|buyback|repurchase|(increases?|hikes?) .*dividend|expands?|partner(s|ed|ship)?|sides with)\b/gi;
const BAD = /\b(miss(es|ed)?|cuts?|lowers?|lowered|downgrad(e|es|ed)|reject(s|ed)?|denie[sd]|loses?|lost|loss(es)?|falls?|fell|drops?|slid(e|es)?|slips?|sinks?|plung(e|es|ed)|tumbl(e|es|ed)|slump(s|ed)?|weak(er)?|probes?|investigat(es|ed|ion|ing)|lawsuits?|sue[sd]?|suing|recall(s|ed)?|halts?|halted|delay(s|ed)?|warn(s|ed|ing)?|fail(s|ed|ure)?|layoffs?|fraud|breach|hack(ed|ers)?|fined|penalty|resigns?|shortage|concerns?|fears?|bankruptcy|bans?|banned|suspend(s|ed)?|hits .*shares|below (consensus|estimates|expectations))\b/gi;
const TARGET = /\bto \$([\d.,]+\d),? from \$([\d.,]+\d)/i;
/**
 * Good or bad by the words of a headline alone. Words can't tell whom the news hurts, so many stay unclear.
 * @param {string} title @param {string | null} [topic] @returns {Side}
 */
export function sideByWords(title, topic = null) {
  const t = title.match(TARGET);
  if (t) { const [to, from] = [t[1], t[2]].map(x => +x.replace(/,/g, '')); return to > from ? 'good' : to < from ? 'bad' : 'unclear'; }
  if (topic === 'deal') return 'unclear'; // whether a price is a good one no word says
  const g = title.match(GOOD)?.length ?? 0, b = title.match(BAD)?.length ?? 0;
  return g && !b ? 'good' : b && !g ? 'bad' : 'unclear';
}

/** Words that would tell a member what to do, or judge the price. No label may have them. */
const ADVICE = /\b(buy|buying|sell|selling|hold|bargain|cheap|expensive|undervalued|overvalued|opportunity|avoid|dip)\b/i;
export const LONGEST = 26;
/**
 * A label the AI wrote, or the name of its kind when it breaks a rule: at most four short words, no advice, and no number that is not in the headlines.
 * @param {unknown} label @param {string} kind @param {string[]} titles
 */
export function safeLabel(label, kind, titles) {
  const t = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim().replace(/[.!]$/, '') : '', all = titles.join(' ');
  const fine = t.length >= 3 && t.length <= LONGEST && t.split(' ').length <= 4 && /^[\p{L}\p{N} &'’.$%-]+$/u.test(t) && !ADVICE.test(t) && (t.match(/\d[\d.,]*/g) ?? []).every(n => all.includes(n));
  return fine ? t.charAt(0).toUpperCase() + t.slice(1) : KINDS[kind]?.[0] ?? KINDS.other[0];
}
