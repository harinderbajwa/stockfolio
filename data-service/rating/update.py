"""Makes the ratings on the website again, from fresh downloads to a report of what changed.

    python3 -m rating.update --work work

Every step keeps what it has, so a stopped run goes on where it was: start it again with the same --work. A new update
needs a new or empty folder. The website's file is only replaced when nothing looks wrong; the reasons are in report.md.
"""
import argparse
import datetime as dt
import json
import shutil
from collections import Counter
from multiprocessing import Pool
from pathlib import Path

from filings.archive import Archive, download, save
from filings.build import STALE, WORKERS, build
from filings.companies import common_tickers
from filings.market import price_on, update
from filings.sec import BULK, Store

from .app import website_file
from .model import ASSETS_WITHOUT_MARKET_VALUE, LETTERS, SMALLEST_MARKET_VALUE
from .write import write

WEBSITE = Path("../data/company-rating/ratings.json")
FUNDS = "6221"  # the industry code of funds that hold gold, oil or coins; they are not companies
ROOM = 0.7  # companies this much below the smallest size are still read, because the count used here is a rough one
# What stops an update
FEWEST_PRICES, FEWEST_LETTERS, MOST_LOST = 0.97, 0.95, 0.03
MOST_FAILED = 0.01
MOST_JUMPS, MOST_JUMPS_SAME_REPORT = 0.06, 0.02  # letters that moved by two or more

_shared = {}


def _open(store):
    _shared["store"] = store


def worth_reading(facts, last_report, price, as_of):
    """Whether a company still reports and may be large enough to rate. `last_report` is the period of its newest report.

    The bulk file lacks the newest figures of companies that file together, so an old figure there does not mean that a company stopped."""
    since = lambda days: (dt.date.fromisoformat(as_of) - dt.timedelta(days=days)).isoformat()
    if not last_report or last_report < since(STALE):
        return False
    amounts = lambda family, label: [r for rows in facts.get(family, {}).get(label, {}).get("units", {}).values() for r in rows]
    assets = [r for r in amounts("us-gaap", "Assets") if r["form"].startswith("10-")]
    if not assets:
        return False
    shares = [r["val"] for r in amounts("dei", "EntityCommonStockSharesOutstanding") if r["filed"] > since(STALE + 30)]
    if max(assets, key=lambda r: (r["end"], r["filed"]))["val"] >= ASSETS_WITHOUT_MARKET_VALUE or not shares or not price:
        return True
    return max(shares) * price >= ROOM * SMALLEST_MARKET_VALUE  # the largest count seen, so that a split can't hide a company


def _choose(job):
    cik, ticker, price, as_of = job
    store = _shared["store"]
    if (store.submissions(cik) or {}).get("sic") == FUNDS:
        return None
    reports = store.filings(cik, as_of)
    found = reports and store.company_facts(cik)
    return ticker if found and worth_reading(found["facts"], max(r[1] for r in reports), price, as_of) else None


def choose(store, market, as_of):
    jobs = [(cik, ticker, (market.get(ticker) or {}).get("price"), as_of) for cik, (ticker, _, _) in common_tickers(store.listed()).items()]
    with Pool(WORKERS, _open, (store,)) as pool:
        return sorted(filter(None, pool.imap_unordered(_choose, jobs, chunksize=20)))


def year_before(store, market, tickers, as_of, work):
    """Datasets as they would have been a year ago, for the letter a year earlier."""
    day = f"{int(as_of[:4]) - 1}{as_of[4:]}".replace("-02-29", "-02-28")
    folder = work / "store-before"
    folder.mkdir(exist_ok=True)
    for name in BULK:
        if not (folder / name).exists():
            (folder / name).symlink_to((store.folder / name).resolve())
    old = {t: {"price": price_on(m, day), "splits": m["splits"]} for t, m in market.items() if m}
    (folder / "market.json").write_text(json.dumps(old))
    year, quarter = int(day[:4]), (int(day[5:7]) + 2) // 3
    sets = download(store.folder / "sets", (year - 1, quarter), (year, quarter))
    companies = {cik for cik, (ticker, _, _) in common_tickers(store.listed()).items() if ticker in tickers}
    save(sets, work / "archive", [day], {day: companies}, WORKERS)
    return build(Archive(folder, work / "archive"), work / "datasets-before", day, tickers)


def changes(old, new):
    """What moved between two files of the website, by company number."""
    a, b = ({k: c for k, c in f["companies"].items() if "letter" in c} for f in (old, new))
    names = {}
    for f in (old, new):
        for symbol, cik in f["symbols"].items():
            names[cik] = min(symbol, names.get(cik, symbol), key=lambda s: (len(s), s))
    both = a.keys() & b.keys()
    steps = {k: LETTERS.index(b[k]["letter"]) - LETTERS.index(a[k]["letter"]) for k in both}
    return {
        "before": len(a), "after": len(b), "both": len(both), "names": names, "steps": {k: s for k, s in steps.items() if s},
        "same_report": {k for k in both if a[k]["filed"] == b[k]["filed"]}, "lost": sorted(a.keys() - b.keys()), "new": sorted(b.keys() - a.keys()),
    }


def problems(found, prices, outcomes):
    """Why an update should not be used, in words. `prices` is the share of companies with one."""
    jumps = [k for k, s in found["steps"].items() if abs(s) > 1]
    same = [k for k in jumps if k in found["same_report"]]
    failed = outcomes.get("failed", 0) / max(1, sum(outcomes.values()))
    tests = [
        (prices < FEWEST_PRICES, f"Only {prices:.1%} of the companies have a price."),
        (failed > MOST_FAILED, f"{failed:.1%} of the companies could not be read."),
        (found["after"] < FEWEST_LETTERS * found["before"], f"Letters fell from {found['before']} to {found['after']}."),
        (len(found["lost"]) > MOST_LOST * found["before"], f"{len(found['lost'])} companies lost their letter."),
        (len(jumps) > MOST_JUMPS * found["both"], f"{len(jumps)} letters moved by two or more."),
        (len(same) > MOST_JUMPS_SAME_REPORT * max(1, len(found["same_report"])), f"{len(same)} letters moved by two or more without a new report."),
    ]
    return [text for wrong, text in tests if wrong]


def report(old, new, found, stops):
    """The text for the pull request. No prices."""
    def line(k):
        a, b = old["companies"][k], new["companies"][k]
        parts = [(y - x, f) for f, x, y in zip(new["factors"], a["factors"], b["factors"]) if x is not None and y is not None]
        most = max(parts, key=lambda p: abs(p[0]), default=None)
        why = f"{most[1].lower()} {most[0]:+d} places" if most else "factors changed"
        return f"| {found['names'][k]} | {a['letter']} to {b['letter']} | {why} | {'no' if k in found['same_report'] else b['filed']} |"

    def gone(k):
        now = new["companies"].get(k)
        return f"{found['names'][k]} ({'no longer on the list' if now is None else 'now ' + now['kind'] if now['kind'] != 'standard' else 'missing ' + ', '.join(now['missing']).lower()})"

    moved = found["steps"]
    jumps = sorted((k for k, s in moved.items() if abs(s) > 1), key=lambda k: found["names"][k])
    text = [f"Ratings of {new['as_of']} (before: {old['as_of']}).", ""]
    text += ["**Not used, because:**", *(f"- {s}" for s in stops), ""] if stops else []
    text += [
        f"- {found['after']:,} companies have a letter (before: {found['before']:,}).",
        f"- {found['both'] - len(found['same_report']):,} of them filed a new report.",
        f"- {sum(s > 0 for s in moved.values())} letters went up and {sum(s < 0 for s in moved.values())} went down, {len(jumps)} by two or more.", "",
    ]
    if jumps:
        text += ["| Company | Letter | Largest change | New report |", "| --- | --- | --- | --- |", *map(line, jumps), ""]
    if found["lost"]:
        text += [f"Without a letter now ({len(found['lost'])}): {', '.join(map(gone, found['lost']))}", ""]
    if found["new"]:
        text += [f"New letters ({len(found['new'])}): {', '.join(found['names'][k] + ' ' + new['companies'][k]['letter'] for k in found['new'])}", ""]
    return "\n".join(text)


def run(store, work, website):
    """Returns the reasons not to use the update, none when all is well."""
    work.mkdir(parents=True, exist_ok=True)
    notes = work / "run.json"
    state = json.loads(notes.read_text()) if notes.exists() else {}
    saved = store.folder / "market.json"

    def done(**found):
        state.update(found)
        notes.write_text(json.dumps(state))
        print(dt.datetime.now().strftime("%H:%M"), ", ".join(found), "ready", flush=True)

    if "bulk" not in state:
        store.refresh()
        saved.unlink(missing_ok=True)
        done(bulk=dt.date.today().isoformat())
    if "as_of" not in state:
        listed = [t for t, _, _ in common_tickers(store.listed()).values()]
        known = json.loads(saved.read_text()) if saved.exists() else {}
        market = update(saved, [t for t in listed if t not in known])
        market = update(saved, [t for t in listed if not market[t]])  # Yahoo sometimes refuses when asked a lot
        done(as_of=Counter(m["day"] for m in market.values() if m and m["day"]).most_common(1)[0][0])
    market, as_of = json.loads(saved.read_text()), state["as_of"]
    if "tickers" not in state:
        done(tickers=choose(store, market, as_of))
    tickers = set(state["tickers"])
    if "outcomes" not in state:
        done(outcomes=build(store, work / "datasets", as_of, tickers))  # also fetches the pages it lacks
    if "before" not in state:
        done(before=year_before(store, market, tickers, as_of, work))
    write(work / "datasets", work / "ratings", as_of, work / "datasets-before")
    made = work / "ratings.json"
    website_file(work / "ratings", work / "datasets", store.folder, made)
    old, new = json.loads(website.read_text()), json.loads(made.read_text())
    found = changes(old, new)
    prices = sum(bool((market.get(t) or {}).get("price")) for t in tickers) / len(tickers)
    stops = problems(found, prices, state["outcomes"])
    (work / "report.md").write_text(report(old, new, found, stops))
    if not stops:
        shutil.copyfile(made, website)
    return stops


def main():
    parser = argparse.ArgumentParser(prog="rating.update", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--store", type=Path, default=Path("store"), help="folder for downloaded files, about 16 GB")
    parser.add_argument("--work", type=Path, default=Path("work"), help="folder for this update")
    parser.add_argument("--website", type=Path, default=WEBSITE)
    options = parser.parse_args()
    stops = run(Store(options.store), options.work, options.website)
    print((options.work / "report.md").read_text())
    raise SystemExit(1 if stops else 0)


if __name__ == "__main__":
    main()
