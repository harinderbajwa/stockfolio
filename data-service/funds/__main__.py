"""What the best-known stock ETFs hold, for "Inside your funds" on Portfolio.

    python3 -m funds --store store --out ../data/fund-holdings.json

Every fund tells the SEC each quarter what it holds (form N-PORT). This reads the newest public one of each fund in
funds/list.txt and keeps the companies with a US ticker. Run it again once a quarter, about two months after it ends.
Funds that borrow or bet against stocks do not belong in the list: their holdings do not say what they do.
"""
import argparse
import datetime as dt
import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from filings.sec import ARCHIVE, get

from .read import companies, holdings, tickers, weights

SEC = "https://www.sec.gov"
# Funds the SEC does not list by ticker: ticker -> SEC number
TRUSTS = {"SPY": 884394, "DIA": 1041130, "MDY": 936958}


def symbols(today, folder):
    """CUSIP -> ticker, from the SEC's half-monthly lists of trades that were not settled in time."""
    found, months = {}, 0
    for back in range(8):  # oldest last, so the newest ticker of a CUSIP wins
        year, month = divmod(today.year * 12 + today.month - 1 - back, 12)
        for half in "ba":
            name = f"cnsfails{year}{month + 1:02d}{half}.zip"
            path = folder / name
            if not path.exists() and (body := get(f"{SEC}/files/data/fails-deliver-data/{name}")):
                path.write_bytes(body)
            if path.exists():
                months += 1
                for cusip, ticker in tickers(path).items():
                    found.setdefault(cusip, ticker)
    if months < 6:
        raise SystemExit(f"Only {months} ticker lists could be read.")
    return found


def newest(ticker, numbers, folder):
    """The newest public report of a fund: (address of the filing, its XML), or None."""
    cik, series = numbers[ticker] if ticker in numbers else (TRUSTS.get(ticker),) * 2
    if not cik:
        return None
    feed = get(f"{SEC}/cgi-bin/browse-edgar?action=getcompany&CIK={series}&type=NPORT-P&count=10&output=atom") or b""
    first = re.search(rb"<accession-number>([\d-]+)<", feed)
    if not first:
        return None
    accession = first[1].decode()
    path = folder / f"{accession}.xml"
    where = f"{ARCHIVE}/{cik}/{accession.replace('-', '')}"
    if not path.exists():
        body = get(f"{where}/primary_doc.xml")
        if not body:
            return None
        path.write_bytes(body)
    return f"{where}/{accession}-index.htm", path.read_text("utf8")


def main():
    parser = argparse.ArgumentParser(prog="funds", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--store", default="store", help="folder for downloaded files")
    parser.add_argument("--out", default="../data/fund-holdings.json")
    options = parser.parse_args()
    folder = Path(options.store) / "funds"
    folder.mkdir(parents=True, exist_ok=True)

    wanted = Path(__file__).with_name("list.txt").read_text().split()
    numbers = {row[3]: (row[0], row[1]) for row in json.loads(get(f"{SEC}/files/company_tickers_mf.json"))["data"]}
    listed = {row["ticker"]: row["cik_str"] for row in json.loads(get(f"{SEC}/files/company_tickers.json")).values()}
    # "BRKB" in the list of trades is "BRK-B" on the website
    dashed = {t.replace("-", ""): t for t in listed if "-" in t and t.replace("-", "") not in listed}
    known = {cusip: dashed.get(t, t) for cusip, t in symbols(dt.date.today(), folder).items()}
    with ThreadPoolExecutor(6) as pool:
        reports = dict(zip(wanted, pool.map(lambda t: newest(t, numbers, folder), wanted)))
    missing = [t for t, r in reports.items() if not r]
    if len(missing) > len(wanted) / 20:
        raise SystemExit(f"No report found for {' '.join(missing)}")

    read = {t: (where, *holdings(xml)) for t, (where, xml) in ((t, r) for t, r in reports.items() if r)}
    who = companies([h for _, _, rows in read.values() for h in rows], known, listed)
    funds = {t: {"day": day, "report": where, **weights(rows, who)} for t, (where, day, rows) in sorted(read.items())}
    used = {s for f in funds.values() for s in f["in"]}
    out = {"also": {t: main for main, _, all_ in {id(w): w for w in who.values()}.values() if main in used for t in all_ if t != main},
           "names": {main: name for main, name, _ in who.values() if main in used}, "funds": funds}
    Path(options.out).write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(len(funds), "funds,", len(used), "companies; not found:", " ".join(missing) or "none", "; oldest:", min(f["day"] for f in funds.values()))


if __name__ == "__main__":
    main()
