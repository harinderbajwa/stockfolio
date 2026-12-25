"""How often companies kept their sales growing at some pace, for "How often does that happen?" on the website.

    python3 -m rating.odds --store store --past store/past/past.pkl --out ../data/growth-odds.json

Each case is a normal company on June 30 of a year, with a public float of at least $300 million by then, including those
that later failed or were bought (see past.py). Growth of each later year is read from the annual report of that year,
which prints the year before beside it, so a sold or added business counts the same in both.
"""
import argparse
import datetime as dt
import json
import pickle
import zipfile
from bisect import bisect_left, bisect_right
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path
from statistics import mean

from filings.figures import FLOWS

FIRST, LAST = 2012, 2026  # the days of past.py; the last one is only used to look back from
YEARS = (1, 2, 3)  # 5 years was off by up to 19 points in the test below, so the website does not show it
# Growth of the last year and yearly sales, the two things that say most about later growth. Upper ends of the groups.
GROWTH = (0, 0.05, 0.10, 0.20, 0.30, 0.50)
SALES = (1e9, 10e9)
LEAST = 100  # cases a group needs, else all sizes are taken together
SPLIT = 2019  # the test makes the odds from what was known by then, and checks them on what followed
SMALLEST = 10e6  # yearly sales; growth from less than this says little
STEPS = [n / 100 for n in range(0, 101)]

_shared = {}


def _open(path):
    _shared["facts"] = zipfile.ZipFile(path)


def _day(text):
    return dt.date.fromisoformat(text).toordinal()


def yearly(facts):
    """[(day filed, last day of the year, sales, growth)] of one company, oldest first."""
    reports = defaultdict(lambda: defaultdict(dict))
    for label in FLOWS["sales"][1]:
        for r in facts["facts"].get("us-gaap", {}).get(label, {}).get("units", {}).get("USD", []):
            if r["form"].startswith("10-K") and "start" in r and 350 <= _day(r["end"]) - _day(r["start"]) <= 380:
                reports[r["filed"], r["accn"]][label][_day(r["end"])] = r["val"]
    found = {}
    for (filed, _), labels in sorted(reports.items()):
        end = max(e for days in labels.values() for e in days)
        both = [(days[end], days[e]) for days in labels.values() if end in days for e in days if 355 <= end - e <= 375]
        if both and _day(filed) - end < 400:
            now, before = max(both)
            if before >= SMALLEST and now > 0 and not any(abs(end - e) < 20 for e in found):
                found[end] = (filed, end, now, now / before - 1)
    return sorted(found.values())


def _one(job):
    cik, days = job
    try:
        rows = yearly(json.loads(_shared["facts"].read(f"CIK{cik:010d}.json")))
    except KeyError:
        return []
    cases = []
    for day in days:
        known = [n for n, r in enumerate(rows) if r[0] <= day and _day(day) - r[1] < 460]
        if not known:
            continue
        at, year = known[-1], int(day[:4])
        after, growth, total = {}, 1, 0
        for row in rows[at + 1:]:
            total += 1
            if abs(row[1] - rows[at][1] - round(365.25 * total)) > 20:
                break  # a year is missing
            growth *= 1 + row[3]
            after[total] = growth ** (1 / total) - 1
        cases.append({"cik": cik, "year": year, "sales": rows[at][2], "growth": rows[at][3],
                      "after": {n: after.get(n) for n in YEARS if year + n <= LAST}, "last": rows[-1][1] - rows[at][1]})
    return cases


def read(facts, past, workers=4):
    """All cases, one per company and year."""
    jobs = [(cik, sorted(d for d, r in p["ratings"].items() if r["kind"] == "standard")) for cik, p in past.items()]
    with Pool(workers, _open, (facts,)) as pool:
        return [c for cases in pool.imap_unordered(_one, [j for j in jobs if j[1]], chunksize=20) for c in cases]


def group(case):
    return bisect_right(GROWTH, case["growth"]), bisect_right(SALES, case["sales"])


def table(cases, years):
    """{(growth group, size group or None for all sizes): sorted growth a year over the years that followed}"""
    found = defaultdict(list)
    for case in cases:
        value = case["after"].get(years)
        if value is not None:
            growth, size = group(case)
            found[growth, size].append(value)
            found[growth, None].append(value)
            found[None, None].append(value)
    return {k: sorted(v) for k, v in found.items()}


def share(values, target):
    """How many of them grew at least this much a year."""
    return (len(values) - bisect_left(values, target)) / len(values)


def pick(groups, case):
    growth, size = group(case)
    best = groups.get((growth, size), ())
    return best if len(best) >= LEAST else groups[growth, None]


def test(cases, years, split, targets=(0, 0.05, 0.10, 0.15, 0.20, 0.30)):
    """Odds from starts whose outcome was known by `split`, against what followed from later starts."""
    groups = table([c for c in cases if c["year"] + years <= split], years)
    later = [c for c in cases if c["year"] >= split and c["after"].get(years) is not None]
    ours, plain, buckets = [], [], defaultdict(list)
    for case in later:
        for target in targets:
            said, happened = share(pick(groups, case), target), case["after"][years] >= target
            ours.append((said - happened) ** 2)
            plain.append((share(groups[None, None], target) - happened) ** 2)
            buckets[min(9, int(said * 10))].append((said, happened))
    return mean(ours), mean(plain), len(later), {k: (mean(s for s, _ in v), mean(h for _, h in v), len(v)) for k, v in sorted(buckets.items())}


def write(cases, path):
    """What the website reads: for each number of years and group, how many in 1,000 grew at least 0%, 1%, ... 100% a year."""
    out = {"starts": [FIRST, LAST - 1], "growth": GROWTH, "sales": SALES, "years": {}}
    for years in YEARS:
        groups, gone, names = table(cases, years), defaultdict(lambda: [0, 0]), defaultdict(set)
        for case in cases:
            if years in case["after"]:
                for key in (group(case), (group(case)[0], None)):
                    gone[key][0] += case["after"][years] is None
                    gone[key][1] += 1
                    if case["after"][years] is not None:
                        names[key].add(case["cik"])
        rows = {}
        for growth in range(len(GROWTH) + 1):
            for size in (0, 1, 2, None):
                values = groups.get((growth, size), [])
                if size is None or len(values) >= LEAST:
                    left, all_ = gone[growth, size]
                    rows[f"{growth}{'' if size is None else size}"] = {"cases": len(values), "companies": len(names[growth, size]), "gone": round(left / all_, 3), "share": [round(1000 * share(values, s)) for s in STEPS]}
        out["years"][years] = rows
    Path(path).write_text(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="rating.odds", description=__doc__)
    parser.add_argument("--store", default="store")
    parser.add_argument("--past", default="store/past/past.pkl")
    parser.add_argument("--out", default="../data/growth-odds.json")
    options = parser.parse_args()
    cases = read(Path(options.store) / "companyfacts.zip", pickle.loads(Path(options.past).read_bytes()))
    print(len(cases), "cases,", len({c["cik"] for c in cases}), "companies")
    for years in YEARS:
        ours, plain, count, buckets = test(cases, years, SPLIT)
        print(f"{years} years: error {ours:.4f} against {plain:.4f} without groups, {count} later cases")
        for said, happened, n in buckets.values():
            print(f"   said {100 * said:3.0f}%  happened {100 * happened:3.0f}%  ({n})")
    write(cases, options.out)
