"""Reading a fund's own report to the SEC. Pure, apart from opening a downloaded file."""
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict, namedtuple

Holding = namedtuple("Holding", "name lei cusip part")
SMALLEST = 0.005  # percent of a fund; anything below adds nothing anyone could see


def tickers(path):
    """CUSIP -> ticker from one list of unsettled trades."""
    found = {}
    with zipfile.ZipFile(path) as z:
        for line in z.read(z.namelist()[0]).decode("latin1").splitlines()[1:]:
            cells = line.split("|")
            if len(cells) > 4 and len(cells[1]) == 9 and re.fullmatch(r"[A-Z]{1,5}", cells[2]):
                found[cells[1]] = cells[2]
    return found


def holdings(xml):
    """The day a report is about, and the shares of companies a fund owned then, in percent of the fund."""
    root = ET.fromstring(xml.encode())
    for part in root.iter():
        part.tag = part.tag.split("}")[-1]
    rows = []
    for one in root.iter("invstOrSec"):
        text = lambda tag: (one.findtext(tag) or "").strip()
        # shares only: no bonds, futures, short bets or other funds (issuer RF, a registered fund)
        if text("assetCat") != "EC" or text("payoffProfile") == "Short" or text("issuerCat") == "RF":
            continue
        isin = one.find("identifiers/isin")
        isin = isin.get("value", "") if isin is not None else ""
        # a US or Canadian ISIN holds the CUSIP, which some funds leave out
        cusip = isin[2:11] if re.fullmatch(r"(US|CA)[A-Z0-9]{9}\d", isin) else text("cusip")
        lei = text("lei")
        rows.append(Holding(text("name"), lei if re.fullmatch(r"[A-Z0-9]{18}\d\d", lei) else "", cusip if re.fullmatch(r"(?!0{9})[A-Z0-9]{9}", cusip) else "", float(text("pctVal") or 0)))
    return root.findtext(".//repPdDate"), rows


def short(name):
    """"Coca-Cola Co/The" and "NVIDIA CORP" without the legal words."""
    name = re.sub(r"\s*(/The|, The|\(The\)|/[A-Z]{2}/?)$", "", name.strip(), flags=re.I)
    for _ in range(3):
        cut = re.sub(r"[\s,&]+(Inc|Incorporated|Corp|Corporation|Co|Company|Companies|Cos|Ltd|Limited|PLC|NV|N\.V|SA|S\.A|AG|SE|LLC|LP|L\.P|Holdings?|Hldgs?|Group|Class [A-C]|Cl [A-C]|ADR|The)\.?$", "", name, flags=re.I)
        if len(cut) < 2:
            break
        name = cut
    return name.title() if len(name) > 5 and name.isupper() else name


def companies(rows, known, numbers):
    """Which company each holding is: CUSIP, or LEI without one -> (main ticker, name, all its tickers).

    `known` gives the ticker of a CUSIP, `numbers` the SEC's company number of a ticker. Classes of one company, such as GOOG
    and GOOGL, share that number. Its shares in another country, such as Taiwan Semiconductor in Taipei, have no US ticker
    and are found by their legal entity number (LEI). The main ticker is the one funds own most of."""
    def listed(r):
        ticker = known.get(r.cusip)
        return ticker and (numbers.get(ticker) or ticker)

    votes = defaultdict(Counter)  # a few funds give a wrong LEI, so it goes by what most say
    for r in rows:
        if r.lei and listed(r):
            votes[r.lei][listed(r)] += 1
    of_lei = {lei: given.most_common(1)[0][0] for lei, given in votes.items()}

    money, called = defaultdict(Counter), defaultdict(Counter)
    for r in rows:
        if company := listed(r):
            money[company][known[r.cusip]] += r.part
            called[company][short(r.name)] += 1
    others = defaultdict(set)
    for ticker, number in numbers.items():
        others[number].add(ticker)
    who = {c: (t.most_common(1)[0][0], called[c].most_common(1)[0][0], tuple(sorted(set(t) | others[c]))) for c, t in money.items()}
    return {r.cusip or r.lei: who[c] for r in rows if (c := listed(r) or of_lei.get(r.lei))}


def weights(rows, who):
    """{"stocks": percent of the fund in shares, "in": {ticker: percent}}, biggest first."""
    parts = Counter()
    for r in rows:
        company = who.get(r.cusip or r.lei)
        if company:
            parts[company[0]] += r.part
    return {"stocks": round(sum(r.part for r in rows), 1), "in": {t: round(p, 2) for t, p in parts.most_common() if p >= SMALLEST}}
