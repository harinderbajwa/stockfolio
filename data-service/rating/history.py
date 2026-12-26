"""The past cases behind "Similar past situations": one row per ordinary company and June 30, with what was public then.

    python3 -m rating.history --store store --out ../data/past-cases.json

Each case holds only what had been filed or traded by that day. What came later is kept apart: how a company ended
(bankruptcy, bought, left the stock market), from its own SEC filings, so companies without a price today stay in the list.
Their prices come from the SEC, see gone.py.
Yahoo's prices stay on this machine. The file only says in which tenth of all cases a price-based figure fell, and in which band
of MOVES the price moved over the next year; the website reads the prices of the few cases it shows when it shows them.
"""
import argparse
import datetime as dt
import json
import math
import pickle
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool
from pathlib import Path
from statistics import pstdev

from filings.market import is_split

from . import gone
from .odds import yearly
from .scoring import Company, factor_scores, rank

FIRST, LAST = 2012, 2025  # June 30 of these years; a year has to pass before a case is complete
MARKET = "SPY"
CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?period1=1301616000&period2={}&interval=1d&events=split"
SUBMISSIONS = "https://data.sec.gov/submissions/CIK{:010d}.json"
YEAR, QUARTER = 252, 63  # trading days
BUSINESS = ("Growth", "Profitability", "Strength", "Quality")
PRICE_TAG = ("earnings / price", "free cash flow / price", "sales / enterprise value")
SHARES = ("WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic")
SMALLEST, LARGEST = 3e7, 4e12  # a market value outside this comes from a share count filed in the wrong unit
CLOSE = 45  # days between the notice that a purchase is complete and the end of the listing
AGAIN = 400  # days after which another bankruptcy notice is a new bankruptcy
SILENT = 300  # days without a report after which a company has stopped reporting
PAUSE = 7  # days without trading after which there is no price for a day
MOVES = [-90, -80, -70, -60, -50, -40, -30, -25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200]  # limits between the bands, in percent

_shared = {}


def _day(text):
    return dt.date.fromisoformat(text).toordinal()


def _text(day):
    return dt.date.fromordinal(day).isoformat()


# Prices

def _download(ticker, path, until):
    for attempt in range(3):
        try:
            url = CHART.format(urllib.parse.quote(ticker.replace(".", "-")), until)
            found = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=25))["chart"]["result"][0]
            on = lambda seconds: dt.datetime.fromtimestamp(seconds, dt.timezone.utc).date().toordinal()
            rows = zip(found.get("timestamp", []), found["indicators"]["quote"][0].get("close", []), found["indicators"]["adjclose"][0].get("adjclose", []))
            rows = [(on(t), c, a) for t, c, a in rows if c and a and c > 0 and a > 0]
            splits = [(on(s["date"]), s["numerator"] / s["denominator"]) for s in (found.get("events") or {}).get("splits", {}).values() if s["denominator"]]
            path.write_text(json.dumps({"days": [r[0] for r in rows], "close": [r[1] for r in rows], "full": [r[2] for r in rows], "splits": sorted(splits)}))
            return True
        except urllib.error.HTTPError as problem:
            if problem.code in (400, 404):  # no such ticker
                return False
            time.sleep(1 + 3 * attempt)
        except (OSError, ValueError, KeyError, TypeError):
            time.sleep(1 + 3 * attempt)
    return False


def download(folder, tickers):
    """Daily prices per ticker. A stopped run goes on where it was."""
    folder.mkdir(parents=True, exist_ok=True)
    missing = [t for t in tickers if not (folder / f"{t}.json").exists()]
    with ThreadPoolExecutor(8) as pool:
        return sum(pool.map(lambda t: _download(t, folder / f"{t}.json", int(time.time())), missing))


def price_facts(prices, day):
    """What the price had done by a day: over a year, over three months, and its usual daily swing. None without a full year."""
    days, full = prices["days"], prices["full"]
    at = bisect_right(days, day) - 1
    if at < YEAR or day - days[at] > 7 or days[at] - days[at - YEAR] > 400:
        return None
    steps = [math.log(full[n] / full[n - 1]) for n in range(at - YEAR + 1, at + 1)]
    return {"at": at, "year": full[at] / full[at - YEAR] - 1, "quarter": full[at] / full[at - QUARTER] - 1, "swing": pstdev(steps)}


def moved(prices, day, until):
    """How far the price went between two days, without dividends. None when there is no price for one of them."""
    days, close = prices["days"], prices["close"]
    a, b = (bisect_right(days, d) - 1 for d in (day, until))
    return None if min(a, b) < 0 or day - days[a] > PAUSE or until - days[b] > PAUSE else close[b] / close[a] - 1


def band(move):
    """The band of MOVES a move falls in: 0 is a loss of more than 90%."""
    return bisect_right(MOVES, 100 * move)


def market_value(counts, prices, day):
    """From the newest share count filed by a day and the price as it was traded on that day."""
    known = [c for c in counts if c[0] <= _text(day)]
    if not known:
        return None
    end = max(c[1] for c in known)
    if day - _day(end) > 230:
        return None
    filed, _, _, count = max((c for c in known if c[1] == end), key=lambda c: (c[2], c[0]))  # shortest period, newest filing
    at = bisect_right(prices["days"], day) - 1
    traded = prices["close"][at] * math.prod(f for d, f in prices["splits"] if d > prices["days"][at])  # Yahoo restates old prices after a split
    value = count * math.prod(f for d, f in prices["splits"] if _day(filed) < d <= day and is_split(f)) * traded
    return value if SMALLEST < value < LARGEST else None


# What the filings say

def _about(cik):
    for attempt in range(4):
        try:
            request = urllib.request.Request(SUBMISSIONS.format(cik), headers={"User-Agent": "Stockfolio"})
            found = json.load(urllib.request.urlopen(request, timeout=25))
            return {"name": found["name"], "tickers": found["tickers"], "exchanges": found["exchanges"],
                    "former": [[n["name"], n["from"][:10], n["to"][:10]] for n in found["formerNames"]]}
        except (OSError, ValueError):
            time.sleep(2 + 3 * attempt)
    raise ConnectionError(f"No answer about company {cik}")


def about(path, companies, batch=200):
    """Names, earlier names and today's tickers, from the SEC. Saved after every batch, so a stopped run goes on where it was."""
    saved = json.loads(path.read_text()) if path.exists() else {}
    missing = [c for c in companies if str(c) not in saved]
    with ThreadPoolExecutor(8) as pool:
        for start in range(0, len(missing), batch):
            part, begun = missing[start:start + batch], time.time()
            saved.update(zip(map(str, part), pool.map(_about, part)))
            path.write_text(json.dumps(saved))
            time.sleep(max(0, len(part) / 8 - (time.time() - begun)))  # the SEC allows ten requests a second
    return {int(cik): one for cik, one in saved.items()}


def names(one, days):
    """[name, last day it was used] of a company, oldest first; the last one has no day. Only those used from its first case on."""
    former = sorted((to, name) for name, _, to in one["former"] if to > days[0])
    return [[name, to] for to, name in former if name.lower() != one["name"].lower()] + [[one["name"], None]]


def endings(events, reported, until, listed, last_case):
    """[(what, day)] of one company, oldest first: "bankrupt", "bought", "left" (the stock market) or "silent" (stopped reporting).

    `reported` is the day of its last report, `until` that of the SEC's file, `listed` whether it has a ticker today.
    A notice about one of several listings, or about a new holding company, does not count when the reports go on."""
    notices = [(_day(d), items) for d, form, items in events if form.startswith("8-K")]
    votes = [_day(d) for d, form, _ in events if form.startswith("DEFM")]
    off = sorted(_day(d) for d, form, _ in events if form.startswith(("25", "15-")))
    found = []
    for day in sorted(d for d, items in notices if "1.03" in items):
        if not found or day - _day(found[-1][1]) > AGAIN:
            found.append(("bankrupt", _text(day)))
    for day in off:
        if listed and until < day + 100:
            continue  # too early to tell from a notice about one of its bonds
        near = {item for d, items in notices if abs(d - day) <= CLOSE for item in items.split(",")}
        control = "3.01" in near and ("5.01" in near or "2.01" in near)
        voted = any(0 <= day - v <= 600 for v in votes)
        stopped = reported < day + 100
        if stopped and (control or voted or "5.01" in near):
            found.append(("bought", _text(day)))
        elif stopped and not listed:
            found.append(("left", _text(day)))
        elif control and "5.01" in near and not listed and last_case < day + 365:
            found.append(("bought", _text(day)))  # it goes on reporting because of its bonds
        else:
            continue
        break
    else:
        if until - reported > SILENT and not listed:
            found.append(("silent", _text(reported)))
    return sorted(found, key=lambda f: f[1])


def _open(path):
    _shared["facts"] = zipfile.ZipFile(path)


def _read(job):
    """Share counts, yearly sales, endings and the report behind each case."""
    cik, days, events, until, about = job
    try:
        found = json.loads(_shared["facts"].read(f"CIK{cik:010d}.json"))
    except KeyError:
        return cik, None
    facts, reports = found["facts"].get("us-gaap", {}), {}
    for units in (u for tag in facts.values() for u in tag["units"].values()):
        for r in units:
            if r["form"].startswith(("10-K", "10-Q", "20-F", "40-F")) and r["end"] <= r["filed"]:
                newest = reports.get(r["accn"])
                if newest is None or r["end"] > newest[1]:
                    reports[r["accn"]] = (r["filed"], r["end"], r["form"])
    counts = []
    for tag in SHARES:
        for r in facts.get(tag, {}).get("units", {}).get("shares", []):
            if r["form"].startswith(("10-K", "10-Q")) and "start" in r and r["val"] > 0:
                counts.append((r["filed"], r["end"], _day(r["start"]) - _day(r["end"]), r["val"]))
        if counts:
            break
    behind = {}
    for day in days:
        known = [(end, filed, accn) for accn, (filed, end, form) in reports.items() if filed <= day and accn[11:13] <= day[2:4] and not form.endswith("/A")]
        behind[day] = max(known)[2] if known else None
    last = max((_day(filed) for filed, _, _ in reports.values()), default=0)
    return cik, {"counts": sorted(counts), "sales": yearly(found), "reports": behind,
                 "endings": endings(events, last, until, bool(about["tickers"]), _day(days[-1]))}


# The cases

def limits(values):
    """The nine values that split a list into tenths."""
    order = sorted(values)
    return [order[len(order) * n // 10] for n in range(1, 10)]


def _later(lost, day, end, ends):
    """(the move over the next year, the same against the market, the move over three months) from the SEC's prices."""
    market, first = _shared["market"], lambda until: next(((what, _day(when)) for what, when in ends if day < _day(when) <= until), None)
    found = gone.result(lost, day, end, first(end))
    if not found:
        return None
    rise = moved(market, found[1], end if first(end) else found[2])
    short = gone.result(lost, day, day + 92, first(day + 92))
    return found[0], found[0] - rise, round(short[0], 3) if short else None


def _year(year):
    """All cases of one June 30."""
    past, filed, tickers, folder = (_shared[k] for k in ("past", "filed", "tickers", "prices"))
    day, text = _day(f"{year}-06-30"), f"{year}-06-30"
    market, end = price_facts(_shared["market"], day), _day(f"{year + 1}-06-30")
    rise = moved(_shared["market"], day, end)
    companies, more = [], {}
    for cik, one in past.items():
        rating, known = one["ratings"].get(text), filed.get(cik)
        if not rating or not rating["assets"] or rating["kind"] != "standard" or not known:
            continue
        if any(what != "bankrupt" and when <= text for what, when in known["endings"]) or not known["endings"] and cik not in tickers:
            continue  # already gone by that day, or never on the stock market
        ratios, path = dict(rating["ratios"]), folder / f"{tickers.get(cik)}.json"
        prices = json.loads(path.read_text()) if path.exists() else None
        traded = price_facts(prices, day) if prices else None
        lost = None if traded else _shared["gone"].get(cik)
        if lost:
            traded, prices = gone.facts(lost, day, _shared["market"]["days"]), lost
        sales = [s for s in known["sales"] if s[0] <= text and day - s[1] < 500]
        value = market_value(known["counts"], prices, day) if traded else None
        if value:
            profit, cash = rating["net_income"], ratios.get("free cash flow / profit", (None,))[0]
            if profit is not None:
                ratios["earnings / price"] = (profit / value, "valid")
                if profit > 0 and cash is not None:
                    ratios["free cash flow / price"] = (cash * profit / value, "valid")
            if sales:
                ratios["sales / enterprise value"] = (sales[-1][2] / (value + (ratios.get("debt / assets", (None,))[0] or 0) * rating["assets"]), "valid")
        companies.append(Company(cik, str(cik), "standard", rating["sic"], rating["assets"], ratios, rating["first_day"], rating["period_end"]))
        later = None
        if lost:
            later = _later(lost, day, end, known["endings"])
        elif traded:
            move = moved(prices, day, end)
            later = None if move is None else (move, move - rise, None)
        more[cik] = rating, known, traded, sales, later, lost
    scores = factor_scores(companies, rank(companies))
    read = lambda cik, name: (lambda s: s[0] if isinstance(s, tuple) else s)(scores[cik].get(name))
    against = lambda traded: {"year": traded["year"] - market["year"], "quarter": traded["quarter"] - market["quarter"], "swing": traded["swing"]}
    cases, seen = [], {}
    for company in companies:
        rating, known, traded, sales, later, lost = more[company.id]
        business = [read(company.id, name) for name in BUSINESS]
        if sum(b is not None for b in business) < 3:
            continue
        tag = read(company.id, "Valuation") if sum(company.ratios.get(n, (None,))[0] is not None for n in PRICE_TAG) >= 2 else None
        growth = company.ratios.get("sales growth, 1 year", (None,))[0]
        whole = lambda v: None if v is None else round(v)
        cases.append([company.id, year, *map(whole, business), None if growth is None else round(100 * growth),
                      round(sales[-1][2] / 1e6) if sales else None, whole(rating["net_income"] / 1e6 if rating["net_income"] is not None else None),
                      None if tag is None else min(9, int(tag / 10)), against(traded) if traded else None, known["reports"][text],
                      *((None, None) if later is None else (band(later[0]), band(later[1])))])
        if lost and (traded or later):
            apart = against(traded) if traded else {"year": None, "quarter": None, "swing": None}
            seen[company.id] = [lost["tickers"][lost["part"][bisect_right(lost["days"], day) - 1]], *(None if apart[k] is None else round(apart[k], 4) for k in ("year", "quarter", "swing")),
                                *((None, None) if later is None else (round(later[0], 3), later[2]))]
    return cases, seen, {"year": round(100 * market["year"]), "next": round(100 * rise), "swing": round(100 * market["swing"] * math.sqrt(YEAR))}


COLUMNS = ["company", "year", "growth", "profitability", "strength", "quality", "sales growth, %", "sales, $ million", "profit, $ million",
           "price tag, 9 is cheapest", "year against the market", "three months against the market", "usual swings", "report",
           "band of the next year", "the same, against the market"]
PRICED = 10  # the column where the price-based figures start


def build(store, workers=4):
    """Needs SEC_CONTACT the first time, for the prices of companies that are gone."""
    past = pickle.loads((store / "past" / "past.pkl").read_bytes())
    wanted = {cik: sorted(d for d, r in p["ratings"].items() if r["kind"] == "standard" and FIRST <= int(d[:4]) <= LAST) for cik, p in past.items()}
    wanted = {cik: days for cik, days in wanted.items() if days}
    known = about(store / "past" / "about.json", sorted(wanted))
    tickers = {cik: one["tickers"][0] for cik, one in known.items() if one["tickers"]}
    download(store / "past" / "prices", [MARKET] + sorted(tickers[c] for c in wanted if c in tickers))
    facts = store / "companyfacts.zip"
    until = dt.date(*max(i.date_time for i in zipfile.ZipFile(facts).infolist())[:3]).toordinal()  # the day of the SEC's file
    with Pool(workers, _open, (facts,)) as pool:
        filed = dict(r for r in pool.imap_unordered(_read, [(c, d, past[c]["events"], until, known[c]) for c, d in wanted.items()], chunksize=16) if r[1])
    gone.download(store / "past" / "fails", f"{FIRST - 1}06", f"{LAST + 1}07")
    market = json.loads((store / "past" / "prices" / f"{MARKET}.json").read_text())
    stocks = gone.stocks(store / "past" / "fails")
    by = gone.index(stocks)
    lost = {cik: gone.prices(stocks, by, names(known[cik], days), filed[cik]["counts"], market["days"]) for cik, days in wanted.items() if cik in filed}
    _shared.update(gone={cik: p for cik, p in lost.items() if p}, market=market, past=past, filed=filed, tickers=tickers, prices=store / "past" / "prices")
    with Pool(workers) as pool:  # the workers get _shared with them
        years = dict(zip(range(FIRST, LAST + 1), pool.map(_year, range(FIRST, LAST + 1), chunksize=1)))
    cases = [case for found, _, _ in years.values() for case in found]
    cuts = {name: limits([case[PRICED][name] for case in cases if case[PRICED]]) for name in ("year", "quarter", "swing")}
    cases = [[*case[:PRICED], *(bisect_right(cuts[n], case[PRICED][n]) if case[PRICED] else None for n in cuts), *case[PRICED + 1:]] for case in cases]
    used = sorted({case[0] for case in cases})
    companies = {cik: [names(known[cik], wanted[cik]), tickers.get(cik) if (store / "past" / "prices" / f"{tickers.get(cik)}.json").exists() else None, [e for e in filed[cik]["endings"] if e[1] > wanted[cik][0]]] for cik in used}
    return {"columns": COLUMNS, "market": {year: m for year, (_, _, m) in years.items()}, "limits": {n: [round(v, 4) for v in c] for n, c in cuts.items()}, "moves": MOVES, "companies": companies, "cases": cases,
            "gone": {year: seen for year, (_, seen, _) in years.items()}}


def after(found, case, days=365):
    """What happened to a case within a year, or None when the company simply went on."""
    start = _day(f"{case[1]}-06-30")
    return next((what for what, day in found["companies"][case[0]][2] if start < _day(day) <= start + days), None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="rating.history", description=__doc__)
    parser.add_argument("--store", type=Path, default="store")
    parser.add_argument("--out", type=Path, default="../data/past-cases.json")
    options = parser.parse_args()
    found = build(options.store)
    options.out.write_text(json.dumps(found, separators=(",", ":"), ensure_ascii=False))
    print(len(found["cases"]), "cases,", len(found["companies"]), "companies")
    for year in range(FIRST, LAST + 1):
        cases = [c for c in found["cases"] if c[1] == year]
        ends = [after(found, c) for c in cases]
        print(year, len(cases), "with prices", sum(c[10] is not None for c in cases), "with a next year", sum(c[-1] is not None for c in cases), {w: ends.count(w) for w in ("bankrupt", "bought", "left", "silent")})
