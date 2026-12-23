"""Tests past ratings against what happened next. The pass marks were set before the first result; see the README.

    python3 -m rating.outcomes --store store --out ratings
"""
import argparse
import csv
import pickle
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean, median

from .model import FACTORS, RATIOS, WITH_LETTER
from .past import build, later
from .scoring import Company, coverage, factor_scores, letters, places, rank, score, status, SUFFICIENT, LIMITED

ORDER = "ABCDE"
PERIODS = ((2012, 2018), (2019, 2024))
LAST_KNOWN = 2026
FEW = 5  # companies an industry needs for a middle of its own
WITHOUT_PRICES = {f: w for f, w in FACTORS.items() if f != "Valuation"}
WEIGHTS = {
    "proposed": WITHOUT_PRICES,
    "equal": dict.fromkeys(WITHOUT_PRICES, 1),
    "strength and quality doubled": {**WITHOUT_PRICES, "Strength": 2 * FACTORS["Strength"], "Quality": 2 * FACTORS["Quality"]},
}


class Year:
    """All companies on June 30 of one year, compared once and scored with any weights."""

    def __init__(self, past, year):
        self.day = f"{year}-06-30"
        self.companies = [
            Company(cik, str(cik), r["kind"], r["sic"], r["assets"], r["ratios"], r["first_day"], r["period_end"])
            for cik, p in past.items() for r in [p["ratings"].get(self.day)] if r and r["assets"]
        ]
        self.by_id = {c.id: c for c in self.companies}
        self.ranks = rank(self.companies)
        self.factors = factor_scores(self.companies, self.ranks)

    def rated(self, weights):
        """{company: (letter, score)}"""
        ours = [c for c in self.companies if c.kind in RATIOS]
        states = {c.id: status(c, self.factors[c.id], coverage(c, self.ranks, weights), weights) for c in ours}
        scores = {c.id: score(self.factors[c.id], weights) for c in ours}
        given = letters(scores, ours, {i for i, s in states.items() if s in (SUFFICIENT, LIMITED)})
        return {i: (letter, scores[i]) for i, (letter, _) in given.items() if states[i] in WITH_LETTER}


def bankrupt(company, day, years=2):
    return any(form.startswith("8-K") and "1.03" in items and day < filed <= later(day, years) for filed, form, items in company["events"])


def distress(company, day):
    """Bankruptcy or negative equity within two years; None when equity was already negative."""
    then = company["ratings"][day]
    if then["equity"] is None or then["equity"] <= 0:
        return None
    return bankrupt(company, day) or any(then["period_end"] < end <= later(day, 2) for end in company["negative_equity"])


def later_return(past, year, ids, years):
    """{company: return on assets some years later, minus the middle of its industry's rated companies then}"""
    found = {}
    for id in ids:
        income, assets = past[id]["after"].get(later(year.day, years), (None, None))
        if income is not None and assets and assets > 0:
            found[id] = income / assets
    groups = defaultdict(list)
    for id, value in found.items():
        groups[year.by_id[id].industry].append(value)
    everyone = median(found.values()) if found else 0
    middle = {name: median(v) if len(v) >= FEW else everyone for name, v in groups.items()}
    return {id: value - middle[year.by_id[id].industry] for id, value in found.items()}


def chance_lower(troubled, others):
    """How often a company in distress had the lower score of a random pair; 0.5 is no information."""
    ordered = sorted(others)
    return mean((2 * len(ordered) - bisect_left(ordered, s) - bisect_right(ordered, s)) / 2 / len(ordered) for s in troubled)


def rank_correlation(a, b):
    x, y = (list(places(dict(enumerate(v))).values()) for v in (a, b))
    mx, my = mean(x), mean(y)
    return sum((p - mx) * (q - my) for p, q in zip(x, y)) / (sum((p - mx) ** 2 for p in x) * sum((q - my) ** 2 for q in y)) ** 0.5


def out_of_order(values, rising):
    return sum(not (b > a if rising else b < a) for a, b in zip(values, values[1:]))


def test(past, years, kind, first, last, weights=WITHOUT_PRICES):
    """[(outcome, pass, value for A to E, companies)] and the three numbers that weights are chosen by."""
    troubled, failed, returns, moved = defaultdict(list), defaultdict(list), {1: defaultdict(list), 3: defaultdict(list)}, Counter()
    scores, fits = {True: [], False: []}, {1: [], 3: []}
    for number in range(first, last + 1):
        year = years[number]
        given = {i: g for i, g in year.rated(weights).items() if year.by_id[i].kind == kind}
        for id, (letter, value) in given.items():
            trouble = distress(past[id], year.day)
            if trouble is not None:
                troubled[letter].append(trouble)
                failed[letter].append(bankrupt(past[id], year.day))
                scores[trouble].append(value)
        for ahead in (1, 3):
            if number + ahead <= LAST_KNOWN:
                found = later_return(past, year, given, ahead)
                for id, value in found.items():
                    returns[ahead][given[id][0]].append(value)
                if len(found) >= 50:
                    fits[ahead].append(rank_correlation([given[i][1] for i in found], list(found.values())))
        following = years[number + 1].rated(weights)
        for id, (letter, _) in given.items():
            if id in following:
                moved[abs(ORDER.index(letter) - ORDER.index(following[id][0]))] += 1
    share = lambda groups: [100 * mean(groups[l]) if groups[l] else 0 for l in ORDER]
    middle = lambda groups: [100 * median(groups[l]) for l in ORDER]
    count = lambda groups: sum(map(len, groups.values()))
    bad, close = share(troubled), (moved[0] + moved[1]) / sum(moved.values())
    rows = [
        ("distress within 2 years, %", bad[4] >= 2 * bad[0] and bad[4] > 0 and out_of_order(bad, True) <= 1, bad, count(troubled)),
        ("bankruptcy within 2 years, %", None, share(failed), count(failed)),
        *((f"return on assets after {n} year{'s' * (n > 1)}, points above industry", out_of_order(middle(returns[n]), False) <= 1, middle(returns[n]), count(returns[n])) for n in (1, 3)),
        ("within one letter after a year, %", close >= 0.85, [100 * close], sum(moved.values())),
    ]
    return rows, (chance_lower(scores[True], scores[False]) if scores[True] else None, (mean(fits[1]) + mean(fits[3])) / 2, close)


def run(past, folder):
    years = {n: Year(past, n) for n in range(PERIODS[0][0], PERIODS[-1][1] + 2)}
    rows = []
    for kind in RATIOS:
        for first, last in PERIODS:
            for outcome, passed, values, companies in test(past, years, kind, first, last)[0]:
                rows.append(["proposed", kind, f"{first}-{last}", outcome, "" if passed is None else passed, companies, *(round(v, 2) for v in values), *[""] * (5 - len(values))])
    for name, weights in WEIGHTS.items():
        for first, last in PERIODS:
            for label, value in zip(("chance that distress had the lower score", "rank correlation with later return", "share within one letter"), test(past, years, "standard", first, last, weights)[1]):
                rows.append([name, "standard", f"{first}-{last}", label, "", "", round(value, 4), "", "", "", ""])
    Path(folder).mkdir(parents=True, exist_ok=True)
    with open(Path(folder) / "validation_results.csv", "w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow("weights kind period outcome passed companies A_or_value B C D E".split())
        writer.writerows(rows)
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="rating.outcomes", description=__doc__)
    parser.add_argument("--store", default="store")
    parser.add_argument("--out", default="ratings")
    options = parser.parse_args()
    ready = Path(options.store) / "past" / "past.pkl"
    for row in run(pickle.loads(ready.read_bytes()) if ready.exists() else build(options.store), options.out):
        print(*row, sep=" | ")
