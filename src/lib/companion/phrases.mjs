// Wording that tells people what to do. scripts/check-wording.mjs stops the build when shared research contains it,
// and check.mjs throws away an answer of the research companion that does.

export const PHRASES = [
  /\b(buy|sell) (signals?|now|more|again|it|them|some|a part|at|near|around|below|above|the|only|if|when|everything)\b/i,
  /\b(do not|don['’]t|never|no need to|time to|reasons? to|you (could|can|should|might want to)|better to|consider|wait (to|and|until|before)) (buy|buying|sell|selling|add|adding|hold|trade|act|chase)\b/i,
  /\b(hold or add|hold, (do not|or) add|take (some )?profits?|taking (some )?profits?|stay out|stand aside|skip (it|this)|not one to chase|avoid (it|this|for now)|size down|ramp up|good (time|price|location) (to|for)|wait (for|until) (a|the|it|price)|new money|get out|you should|should you|keep what you have|nothing (else )?to do)\b/i,
];
