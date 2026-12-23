"""Works out what the ratios of every company were on past days, and what happened to it afterwards.

Companies that failed, were bought or left the exchange are included: the list of a day holds everyone who had filed by
then with a public float of at least $300 million on the last annual report. Only facts filed by that day are used.
"""
import datetime as dt
import json
import pickle
import zipfile
from multiprocessing import Pool
from pathlib import Path

from filings.archive import Archive, download, save
from filings.build import STALE, read_company
from filings.figures import BALANCES, Company

from .model import SMALLEST_MARKET_VALUE

FIRST, LAST = 2012, 2026
DAYS = [f"{year}-06-30" for year in range(FIRST, LAST + 1)]
SCALE_ERROR = 100  # a float this many times the earlier ones was filed in the wrong unit
TELLING = ("1.03", "2.01", "3.01", "5.01")  # 8-K items: bankruptcy, a completed purchase, notice of delisting, change of control

_shared = {}


def later(day, years):
    return f"{int(day[:4]) + years}{day[4:]}"


def _open(folder, saved):
    _shared["store"] = Archive(folder, saved)
    _shared["market"] = json.loads((Path(folder) / "market.json").read_text())
    _shared["submissions"] = zipfile.ZipFile(Path(folder) / "submissions.zip")


def _open_facts(folder):
    _shared["facts"] = zipfile.ZipFile(Path(folder) / "companyfacts.zip")


def _float(name):
    body = _shared["facts"].read(name)
    if b"EntityPublicFloat" not in body:
        return None
    units = json.loads(body)["facts"].get("dei", {}).get("EntityPublicFloat", {}).get("units", {})
    return int(name[3:13]), sorted((r["filed"], r["val"]) for rows in units.values() for r in rows if r["form"].startswith("10-K"))


def large_enough(rows, day):
    """Whether the float on the last annual report known on a day reaches the smallest size that is rated."""
    known = [r for r in rows if f"{int(day[:4]) - 1}-01-01" < r[0] <= day]
    if not known:
        return False
    filed, value = known[-1]
    before = [v for f, v in rows if f < filed and v > 0][-3:]
    wrong = value > 5e12 or before and value > SCALE_ERROR * max(before)
    return not wrong and value >= SMALLEST_MARKET_VALUE


def companies_on(folder, days, workers=4):
    """{day: SEC numbers}"""
    names = zipfile.ZipFile(Path(folder) / "companyfacts.zip").namelist()
    found = {day: set() for day in days}
    with Pool(workers, _open_facts, (folder,)) as pool:
        for one in filter(None, pool.imap_unordered(_float, names, chunksize=50)):
            for day in days:
                if large_enough(one[1], day):
                    found[day].add(one[0])
    return found


def _events(cik):
    """[(day, form, 8-K items)] that tell how a company ended."""
    archive = _shared["submissions"]
    try:
        first = json.loads(archive.read(f"CIK{cik:010d}.json"))["filings"]
    except KeyError:
        return []
    blocks = [first["recent"]] + [json.loads(archive.read(f["name"])) for f in first.get("files", []) if f["name"] in archive.NameToInfo]
    return [
        (day, form, items) for b in blocks for form, day, items in zip(b["form"], b["filingDate"], b["items"])
        if form.startswith("8-K") and any(i in items for i in TELLING) or form.startswith(("15-", "25", "DEFM", "S-4"))
    ]


def _one(job):
    cik, days, ticker = job
    store = _shared["store"]
    market = {"price": None, "splits": (_shared["market"].get(ticker) or {}).get("splits", [])}  # past prices of companies that are gone can't be had
    ratings, after, below = {}, {}, set()
    for day in days:
        found = read_company(store, cik, day, market)
        if found and found["reporting"]:
            value = lambda name: found["figures"][(name, 0)].value
            ratings[day] = {"kind": found["kind"], "sic": int(found["sic"] or 0), "period_end": found["period_end"], "first_day": found["first_day"], "assets": value("assets"),
                            "equity": value("equity"), "net_income": value("net_income"), "ratios": {r.name: (r.value, r.status) for r in found["ratios"]}}
    facts = store.company_facts(cik)
    for day in (d for d in DAYS if d > days[0]):
        company = Company(cik, facts, day)
        if company.end and dt.date.fromisoformat(day).toordinal() - company.end <= STALE:
            after[day] = (company.net_income().value, company.balance(BALANCES["assets"]).value)
    company = Company(cik, facts, "9999-12-31")
    for end in {e for label in BALANCES["equity"] for e in company.facts.balances(label)}:
        company.end = end
        equity = company.equity().value
        if equity is not None and equity < 0:
            below.add(dt.date.fromordinal(end).isoformat())
    return cik, {"ratings": ratings, "after": after, "negative_equity": sorted(below), "events": _events(cik)}


def build(folder, workers=4):
    """{company: ratings, after, negative_equity, events}, also saved as past.pkl in `folder`/past."""
    past = Path(folder) / "past"
    quarters = download(past / "sets", (FIRST - 1, 3), (LAST, 2))
    companies = companies_on(folder, DAYS, workers)
    save(quarters, past, DAYS, companies, workers)
    listed = json.loads((Path(folder) / "company_tickers_exchange.json").read_text())["data"]
    tickers = {cik: ticker for cik, _, ticker, _ in reversed(listed)}
    jobs = [(cik, sorted(d for d in DAYS if cik in companies[d]), tickers.get(cik)) for cik in sorted(set().union(*companies.values()))]
    with Pool(workers, _open, (folder, past)) as pool:
        found = dict(pool.imap_unordered(_one, jobs, chunksize=4))
    (past / "past.pkl").write_bytes(pickle.dumps(found))
    return found
