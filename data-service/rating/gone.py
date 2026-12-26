"""Prices of companies that Yahoo no longer knows, from the SEC's fails-to-deliver files.

Each row of those files holds the closing price of the day before for a stock that somebody failed to deliver. Most
stocks are in them on most days, also those that were bought or failed later. They are not adjusted for splits.
A company is found by its name of the time, never by its ticker, because tickers are used again by others.
"""
import datetime as dt
import math
import re
import zipfile
from bisect import bisect_left, bisect_right
from multiprocessing import Pool

from filings.sec import get

PAGE = "https://www.sec.gov/data-research/sec-markets-data/fails-deliver-data"
WIDTH = 28  # the files cut a name after about 30 letters
SAME = {"HOLDINGS": "HLDG", "HOLDING": "HLDG", "HLDGS": "HLDG", "INTERNATIONAL": "INTL", "PROPERTIES": "PPTY", "PPTYS": "PPTY", "PROPERTY": "PPTY",
        "TECHNOLOGIES": "TECH", "TECHNOLOGY": "TECH", "TECHS": "TECH", "TECHNOLOG": "TECH", "GROUP": "GRP", "SYSTEMS": "SYS", "SYSTEM": "SYS", "SERVICES": "SVC", "SVCS": "SVC", "SERVICE": "SVC",
        "FINANCIAL": "FINL", "PHARMACEUTICALS": "PHARMA", "PHARMACEUTICAL": "PHARMA", "PHARMACEUTICLS": "PHARMA", "AMERICAN": "AMER", "LABORATORIES": "LAB", "LABS": "LAB",
        "INDUSTRIES": "IND", "INDS": "IND", "INDUSTRIAL": "INDL", "ENTERPRISES": "ENTERPRISE", "ENTPRS": "ENTERPRISE", "COMMUNICATIONS": "COMM", "COMMUNICATION": "COMM", "COMMUNICATNS": "COMM",
        "RESOURCES": "RES", "RESOURCE": "RES", "NATIONAL": "NATL", "MANUFACTURING": "MFG", "THERAPEUTICS": "THERAPEUTIC", "PRODUCTS": "PROD", "PRODS": "PROD", "PARTNERS": "PARTNER", "PRTNRS": "PARTNER",
        "INFRASTRUCTURE": "INFRASTR", "ENTERTAINMENT": "ENTMT", "MANAGEMENT": "MGMT", "SOLUTIONS": "SOLUTION", "STORES": "STORE", "BRANDS": "BRAND", "AND": "&"}
DROP = {"INC", "CORP", "CORPORATION", "CORPORATIO", "INCORPORATED", "CO", "COMPANY", "LTD", "LIMITED", "LLC", "LP", "PLC", "THE", "COM", "COMMON", "STOCK", "STK", "NEW", "CL", "CLASS",
        "CLA", "CLB", "UNIT", "UNITS", "ORD", "ORDINARY", "SHS", "SH", "SHARES", "CMN", "SBI", "NV", "SA", "&", "OF"}
OTHER = re.compile(r"\b(PFD|PREF|PREFERRED|PERP|WTS?|WARRANTS?|RTS?|RIGHTS|NOTES?|NTS|DEBS?|BONDS?|DEPOSITARY|DEP|ETF|ETN|FUND|WHEN ISSUED|W/I|ESCROW|CVR|TRACKING)\b|%")
PAUSE = 7  # days without a row after which there is no price for a day
FEW = 60  # rows
YEAR, QUARTER, STEPS = 252, 63, 60  # trading days, and the fewest moves for a usual swing
LATE = 30  # days before the end of a company within which its last price has to be
SYMBOL = re.compile(r"^.{2,}(PR[A-Z]?|WS|WI|RTS|REGWAY)$")  # preferred shares, warrants and the like, by their ticker
AGREE = 0.12  # how far a jump may be from a whole split
UP = [1.25, 1.5, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 50]
DOWN = [1 / k for k in (2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100)]


def words(name):
    """A name as the words that tell it from others, the same for "Rouse Properties, Inc." and "ROUSE PPTYS INC COM (DE)"."""
    text = re.sub(r"\(.*?(\)|$)|\s/.*$|/[A-Z]{2,3}/?$", " ", name.upper()).replace("'", "").replace(".COM", "COM").replace(".", "")
    found = [SAME.get(w, w) for w in re.findall(r"[A-Z0-9]+|&", text)]
    kept = [w for n, w in enumerate(found) if w not in DROP and not (n and len(w) == 1 and found[n - 1] in ("CL", "CLASS"))]
    return tuple(kept or found)


def _short(long, short):
    """Whether one word abbreviates another: the same first letter and the others in the same order, as MKT for MARKET."""
    if long[0] != short[0]:
        return False
    rest = iter(long)
    return all(letter in rest for letter in short)


def same(wanted, seen, cut):
    """Whether two names are the same, when the second may be abbreviated or cut off after WIDTH letters."""
    if cut and len(seen) > len(wanted) and any(w.startswith(seen[-1]) for w in DROP):
        seen = seen[:-1]  # the rest of "INC" or the like
    a, b = "".join(wanted), "".join(seen)
    if a == b or cut and len(b) >= 12 and a.startswith(b):
        return True
    if len(seen) > len(wanted) or len(seen) < len(wanted) and not (cut and len(seen) > 1) or len(wanted) == 1:
        return False
    first, begun = wanted[0], seen[0]
    if first != begun and not (len(begun) > max(4, len(first) - 3) and _short(first, begun)):
        return False
    return all(w == s or _short(w, s) or _short(s, w) for w, s in zip(wanted[1:], seen[1:]))


# The files

def _file(path):
    pack, rows = zipfile.ZipFile(path), {}
    for line in pack.read(pack.namelist()[0]).decode("latin1").splitlines()[1:]:
        part = line.split("|")
        try:
            day, price = dt.date(int(part[0][:4]), int(part[0][4:6]), int(part[0][6:])).toordinal(), float(part[-1])
        except (ValueError, IndexError):
            continue  # no price that day, or the count at the end
        if len(part) >= 6 and price > 0 and not (len(part[2]) > 4 and SYMBOL.match(part[2])):
            rows.setdefault(part[1], []).append((day, price, "|".join(part[4:-1]).strip(), part[2]))
    return rows


def download(folder, first, last):
    """The files of the months from `first` to `last`, such as "201106". A stopped run goes on where it was."""
    folder.mkdir(parents=True, exist_ok=True)
    for link, name, month in re.findall(r'href="(/files/[^"]*/([^"/]*(\d{6})[ab][^"/]*\.zip))"', get(PAGE).decode("utf-8", "replace")):
        if first <= month <= last and not (folder / name).exists():
            (folder / name).write_bytes(get("https://www.sec.gov" + link))


def stocks(folder):
    """{CUSIP: (days, prices, {name: [first day, last day]}, {ticker: rows})}, without preferred shares, warrants and the like."""
    found = {}
    with Pool(4) as pool:
        for rows in pool.imap(_file, sorted(folder.glob("*.zip")), chunksize=4):
            for cusip, list_ in rows.items():
                days, prices, names, tickers = found.setdefault(cusip, ([], [], {}, {}))
                for day, price, name, ticker in list_:
                    days.append(day)
                    prices.append(price)
                    names.setdefault(name, [day, day])[1] = day
                    tickers[ticker] = tickers.get(ticker, 0) + 1
    return {c: s for c, s in found.items() if not all(OTHER.search(n) for n in s[2])}


def index(found):
    """The stocks by the first letters of their name, to look a company up."""
    by = {}
    for cusip, (_, _, names, _) in found.items():
        for name, (first, last) in names.items():
            if not OTHER.search(name):
                seen = words(name)
                by.setdefault("".join(seen)[:4], []).append((seen, len(name) >= WIDTH, first, last, cusip))
    return by


def _chain(found, cusips):
    """The CUSIPs of one company one after the other. None when two different companies used the name at the same time."""
    issuers = {}
    for cusip in cusips:  # of several kinds of shares the first issue, 10, which is mostly the common stock, or else the one with the most rows
        issuers.setdefault(cusip[:6], []).append(cusip)
    parts = []
    for list_ in issuers.values():
        kept = []
        for cusip in sorted(list_, key=lambda c: (c[6:8] != "10" or len(found[c][0]) < FEW, -len(found[c][0]))):
            days = found[cusip][0]
            if all(days[0] > found[k][0][-1] - 10 or days[-1] < found[k][0][0] + 10 for k in kept):
                kept.append(cusip)
        parts += kept
    parts.sort(key=lambda c: found[c][0][0])
    return parts if all(found[b][0][0] > found[a][0][-1] - 30 for a, b in zip(parts, parts[1:])) else None


def _count(counts, day, after):
    """The share count of the newest report filed before a day, or of the first one filed after it. What counts is the
    day of filing: a report from after a split gives the count of an earlier quarter as if the split had already happened."""
    text = dt.date.fromordinal(day).isoformat()
    known = [c for c in counts if (c[0] >= text if after else c[0] < text)]
    if not known:
        return None
    filed = (min if after else max)(c[0] for c in known)
    return max((c for c in known if c[0] == filed), key=lambda c: (c[1], c[2]))[3]


def prices(found, by, names, counts, open_days):
    """The prices of one company in the shape rating.history uses, adjusted for splits, with where one CUSIP ends. None when it is not found.

    `names` as in history.names: [name, last day it was used]. `open_days` are the days the market was open."""
    cusips = set()
    for name, _ in names:
        wanted = words(name)
        cusips |= {c for seen, cut, _, _, c in by.get("".join(wanted)[:4], []) if same(wanted, seen, cut)}
    chain = _chain(found, cusips) if cusips else None
    if not chain:
        return None
    before = lambda day: open_days[max(0, bisect_left(open_days, day) - 1)]
    rows = sorted({before(day): (price, n) for n, c in enumerate(chain) for day, price in zip(found[c][0], found[c][1])}.items())
    wild = {n for n in range(1, len(rows) - 1) if all(abs(math.log(rows[n][1][0] / rows[m][1][0])) > math.log(4) for m in (n - 1, n + 1))
            and (rows[n][1][0] > rows[n - 1][1][0]) == (rows[n][1][0] > rows[n + 1][1][0])}  # a wrong price: far from both its neighbors
    rows = [r for n, r in enumerate(rows) if n not in wild]
    days, close, part = [r[0] for r in rows], [r[1][0] for r in rows], [r[1][1] for r in rows]
    splits = []
    for n in range(1, len(days)):
        jump = close[n - 1] / close[n]
        if 0.75 < jump < 1.2 or days[n] - days[n - 1] > 60:
            continue
        before, later = _count(counts, days[n], False), _count(counts, days[n], True)
        grown, swapped = later / before if before and later else None, part[n] != part[n - 1]
        times = min(UP if jump > 1 else DOWN, key=lambda t: abs(math.log(jump / t)))
        off, size = abs(math.log(jump / times)), abs(math.log(times))
        if grown and off < min(AGREE, size / 5) and abs(math.log(grown / times)) < min(0.35, size / 4) or not grown and size > 0.6 and off < 0.04 or swapped and times < 0.3 and off < 0.15:
            splits.append((days[n], times))  # the share count says so, or without one the price alone, or a new number after a reverse split
    full = list(close)
    for day, times in splits:
        for n in range(bisect_left(days, day)):
            full[n] /= times
    return {"days": days, "close": full, "full": full, "splits": splits, "part": part, "tickers": [max(found[c][3], key=found[c][3].get) for c in chain]}


def facts(prices, day, open_days):
    """What the price had done by a day, as history.price_facts says it: over a year, over three months, and its usual daily
    swing, here from days that are up to a week apart. None without rows from the year before."""
    days, close = prices["days"], prices["close"]
    at = bisect_right(days, day) - 1
    today = bisect_right(open_days, day) - 1
    if at < 0 or day - days[at] > PAUSE or today < YEAR:
        return None
    back = []
    for ago in (YEAR, QUARTER):
        then = open_days[today - ago]
        near = min(range(bisect_left(days, then - PAUSE), bisect_right(days, then + PAUSE)), key=lambda n: abs(days[n] - then), default=None)
        if near is None:
            return None
        back.append(close[at] / close[near] - 1)
    steps, place = [], [bisect_left(open_days, d) for d in days[bisect_left(days, open_days[today - YEAR]):at + 1]]
    for n in range(1, len(place)):
        apart, k = place[n] - place[n - 1], at - len(place) + 1 + n
        if 0 < apart <= 5:
            steps.append(math.log(close[k] / close[k - 1]) ** 2 / apart)
    if len(steps) < STEPS:
        return None
    return {"at": at, "year": back[0], "quarter": back[1], "swing": math.sqrt(sum(steps) / len(steps))}


def result(prices, day, end, ending=None):
    """(how far the price went, first day, last day) from a day to the end of the year after it, or None. The days are
    those with a row, at most a week before the ones asked for, so compare with the market on the same days.

    `ending` is how and when the company went, if it went before that end. Then its last price counts: what a buyer paid,
    or what was left. New shares after a bankruptcy are not the old ones."""
    days, close, part = prices["days"], prices["close"], prices["part"]
    a = bisect_right(days, day) - 1
    if a < 0 or day - days[a] > PAUSE:
        return None
    b = bisect_right(days, end) - 1
    if ending:
        what, gone = ending
        if what == "bought":
            b = min(b, bisect_right(days, gone + 10) - 1)
        while what == "bankrupt" and part[b] != part[a]:
            b -= 1
        if days[b] < min(gone, end) - LATE:
            return None
    elif end - days[b] > PAUSE:
        return None
    return (close[b] / close[a] - 1, days[a], days[b]) if b > a else None
