// The guided journal: the questions we ask about a stock, in this order, for everyone. They are the whole list. None
// depends on how much somebody has, on their age, income or goals, or on what we know about the stock, because then a
// question would be advice. The answers are kept as they are written; nobody comments on them.

export type StepId = "why" | "right" | "wrong" | "then" | "date";
export const JOURNAL: { id: StepId; /** for a stock they own, and for one they do not */ ask: [string, string]; hint: string }[] = [
  { id: "why", ask: ["Why do you own it?", "Why do you want to own it?"], hint: "Pick one to start, or write your own. We keep it with the day and the price." },
  { id: "right", ask: ["What will its reports show if you are right?", "What will its reports show if you are right?"], hint: "Pick a question or write your own. We ask you every time it reports." },
  { id: "wrong", ask: ["What would tell you that you were wrong?", "What would tell you that you were wrong?"], hint: "Pick what we can watch for you. The numbers are yours." },
  { id: "then", ask: ["What will you do when that happens?", "What will you do when that happens?"], hint: "Decide now, while you are calm. We show it to you on that day, and you can still change your mind." },
  { id: "date", ask: ["When will you look again, whatever happens?", "When will you look again, whatever happens?"], hint: "Pick a day. We remind you." },
];
