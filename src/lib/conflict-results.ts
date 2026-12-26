// What came after facts about a stock agreed or disagreed, for /scorecard/evidence. Measured in December 2026 with the
// pass mark set before looking: the yearly differences average more than three standard errors from zero and have the
// same sign in 2012 to 2018 and 2019 to 2025. On shuffled results about 1 difference in 190 passed by luck.
//
// Company figures are those filed by June 30 of each year. Companies that were bought or failed since are in, with prices from the SEC
// (data-service/rating/gone.py), their last price when they went within the time. Not in "report" and ON_REPORT: Yahoo's
// calendar forgets the reports and forecasts of a company that is gone.
// Measure again, all of it, after changing a rule in chart-rules/conflict.js, and keep CONFLICT_TEST there in step.

export type Fact = { text: string; up: boolean };
/** Of every 100: `ahead` beat the S&P 500 over the next year, `big` were more than 25 points away from it after three months. */
export type Case = { a: Fact; b: Fact; agree: boolean; n: number; ahead: number; big: number };
export type PairResult = { id: string; title: string; cases: Case[]; /** the differences in `big` that passed */ big: string };

const up = (text: string): Fact => ({ text, up: true }), down = (text: string): Fact => ({ text, up: false });
const row = (a: Fact, b: Fact, n: number, ahead: number, big: number): Case => ({ a, b, agree: a.up === b.up, n, ahead, big });

export const RESULTS: PairResult[] = [
  { id: "price", title: "The company and its price", big: "Large moves were more common for weak companies and after falling prices.", cases: [
    row(up("Company doing well"), down("price falling"), 2505, 44, 13), row(up("Company doing well"), up("price rising"), 5622, 43, 7),
    row(down("Company doing badly"), up("price rising"), 3195, 41, 12), row(down("Company doing badly"), down("price falling"), 3285, 41, 27),
  ] },
  { id: "report", title: "An earnings report and the price that day", big: "Large moves were most common after a miss that the price rose on.", cases: [
    row(up("Earned more than expected"), down("price fell"), 11094, 42, 18), row(up("Earned more than expected"), up("price rose"), 19248, 44, 16),
    row(down("Earned less than expected"), up("price rose"), 3396, 42, 26), row(down("Earned less than expected"), down("price fell"), 9720, 41, 21),
  ] },
  { id: "tag", title: "The business and its price tag", big: "Among expensive stocks, large moves were more common for weak companies.", cases: [
    row(up("Stronger than most"), down("cheaper than most"), 1794, 43, 10), row(up("Stronger than most"), up("more expensive"), 1397, 45, 12),
    row(down("Weaker than most"), up("more expensive"), 1351, 36, 22), row(down("Weaker than most"), down("cheaper than most"), 333, 44, 16),
  ] },
  { id: "loss", title: "Sales and profit", big: "Large moves were about three times as common for companies losing money, growing or not.", cases: [
    row(up("Sales growing"), down("losing money"), 2135, 41, 26), row(up("Sales growing"), up("making a profit"), 9956, 43, 9),
    row(down("Sales shrinking"), up("making a profit"), 2631, 43, 10), row(down("Sales shrinking"), down("losing money"), 1286, 40, 27),
  ] },
];

/** How a stock moved on its report next to the S&P 500, on average in percent, by its price tag among similar companies. */
export const ON_REPORT = [
  { text: "Missed, and more expensive than most", n: 3657, move: -3.3 }, { text: "Missed, and cheaper than most", n: 3739, move: -4.5 },
  { text: "Beat, and more expensive than most", n: 10368, move: 1.8 }, { text: "Beat, and cheaper than most", n: 10846, move: 1.6 },
];

/** Of every 100 cases on June 30, how many have no price now, and how many had none at Yahoo, as still holds for the reports. */
export const NO_PRICES = 11, NO_REPORTS = 28;
