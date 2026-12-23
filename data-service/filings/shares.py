"""How many shares a company has, also when it has several kinds."""
import html
import re

from .facts import MISSING, Fact, Figure, day
from .figures import SHARES
from .instance import read_instance

# Classes that are worth nothing, more or less than the listed one: SEC number -> (class, how many listed shares it equals)
WORTH = {
    1067983: ("CommonClassAMember", 1500),  # Berkshire Hathaway: listed as BRK-B
    1883685: ("CommonClassBMember", 0),  # DraftKings: votes only, no share in profits
    1726173: ("CommonClassBMember", 1 / 5),  # Biglari Holdings: listed as BH-A
}
NOT_COMMON = re.compile(r"Preferred|Warrant|Depositary|Right|Note", re.I)
OLD_AFTER = 200  # days between the count on the cover and the end of the period


def by_class(tagged, accession, cik, filed=""):
    """Adds the share classes on the front page of one filing. When the diluted count of the main class
    is higher, because it already includes every class that converts into it, that count is used."""
    cover = {}
    for t in tagged:
        # some filings also name the company or its owner; the class is what counts here
        classes = [m for axis, m in t.breakdown if "Class" in axis] or [m for axis, m in t.breakdown if "LegalEntity" not in axis]
        if t.label == "EntityCommonStockSharesOutstanding" and len(classes) <= 1 and (classes or not t.breakdown):
            name = classes[0] if classes else ""
            if not NOT_COMMON.search(name):
                cover[name] = t
    if not cover:
        return MISSING
    if "" in cover:
        cover = {"": cover[""]}
    everything = sum(t.value for t in cover.values())
    if len(cover) > 2:  # some front pages also list the total as if it were a class
        cover = {n: t for n, t in cover.items() if abs(2 * t.value - everything) > 0.001 * everything} or cover
    alike = {}  # two classes with exactly as many shares are held as pairs that make one share
    cover = {n: t for n, t in cover.items() if alike.setdefault(t.value, n) == n}
    special, times = WORTH.get(cik, (None, 1))
    parts = [(times if name == special else 1, Fact(f"dei:{t.label} [{name}]", t.unit, None, day(t.end), t.value, "", filed, accession)) for name, t in cover.items()]
    total = sum(times * fact.value for times, fact in parts)
    if special:
        return Figure(total, "read", parts, "share classes added, counted in shares of the listed class")
    newest = max((t.end for t in tagged if "Diluted" in t.label and t.label.startswith("WeightedAverageNumberOf") and t.start), default=None)
    diluted = [t for t in tagged if t.end == newest and t.start and "Diluted" in t.label and t.label.startswith("WeightedAverageNumberOf") and len(t.breakdown) == 1 and "Class" in t.breakdown[0][0]]
    if diluted:
        shortest = min(day(t.end) - day(t.start) for t in diluted)
        top = max((t for t in diluted if day(t.end) - day(t.start) <= shortest + 5), key=lambda t: t.value)
        if total < top.value <= 1.5 * total:
            fact = Fact(f"{top.label} [{top.breakdown[0][1]}]", top.unit, day(top.start), day(top.end), top.value, "", filed, accession)
            return Figure(top.value, "read", [(1, fact)], "diluted count of the main class, which includes the classes that convert into it")
    return Figure(total, "read", parts, "share classes added" if len(parts) > 1 else "")


NUMBERS = dict(zip("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(), range(1, 21)))


def per_listed(front_page):
    """How many ordinary shares one listed share stands for: 1 for most, 13 for BeOne's depositary shares.
    None when the listed share is a depositary share and the front page doesn't say of how many."""
    text = html.unescape(re.sub(r"<[^>]+>", " ", (front_page or "").split('<div style="display: none;">')[0]))
    titles = re.findall(r"Title of (?:12\(b\) Security|each class)(.*?)(?:Trading Symbol|Security Exchange Name|Name of each exchange|$)", re.sub(r"\s+", " ", text))
    for title in titles:
        if not re.search("American Deposit[ao]ry", title, re.I):
            continue
        said = re.search(r"represent\w*(?: the right to receive| an interest in)? (?:\w+ )?\(?([\d,]+|" + "|".join(NUMBERS) + r")\b\)?", title, re.I)
        if not said:
            return None
        word = said[1].lower().replace(",", "")
        return NUMBERS.get(word) or int(word)
    return 1


def in_listed_shares(count, times, diluted):
    """The count in shares as they trade. Some front pages already count depositary shares."""
    if not count or times == 1:
        return count
    if times is None:
        return MISSING
    if diluted and count.value < 3 * diluted.value / times:
        return count
    return Figure(count.value / times, count.status, [(sign / times, fact) for sign, fact in count.parts], f"one listed share stands for {times}")


def diluted_by_class(store, company, filings):
    """Adds the diluted count of the main share class for companies that give none for the whole company."""
    for filed, _, form, accession, document in filings:
        tagged = [t for t in read_instance(store, company.cik, accession, document) if t.start and t.label in SHARES[:-1] and len(t.breakdown) == 1 and "Class" in t.breakdown[0][0]]
        if not tagged:
            continue
        main = max((t for t in tagged if t.end == max(x.end for x in tagged)), key=lambda t: t.value).breakdown
        found = company.facts.flows(SHARES[0], "shares")
        for t in tagged:
            if t.breakdown == main:
                found.setdefault((day(t.start), day(t.end)), Fact(f"{t.label} [{main[0][1]}]", t.unit, day(t.start), day(t.end), t.value, form, filed, accession))


def _on_balance_sheet(tagged, accession, filed):
    """All classes on the newest balance sheet, for front pages that name only one of them."""
    held = {t.breakdown[0][1]: t for t in sorted(tagged, key=lambda t: t.end) if t.label == "CommonStockSharesOutstanding" and len(t.breakdown) == 1 and "Class" in t.breakdown[0][0]}
    newest = max((t.end for t in held.values()), default=None)
    parts = [(1, Fact(f"{t.label} [{name}]", t.unit, None, day(t.end), t.value, "", filed, accession)) for name, t in held.items() if t.end == newest and not NOT_COMMON.search(name)]
    return Figure(sum(fact.value for _, fact in parts), "read", parts, "share classes on the balance sheet added") if len(parts) > 1 else MISSING


def _wrong_scale(diluted, count):
    """Some filings give the diluted count in thousands without saying so, or a thousand times too high."""
    return not 0 < count.value / 100 < diluted.value < 100 * count.value


def outstanding(company, store, newest_filing):
    """Shares for the market value, as counted on the day the filing says.

    The front page is the best source. The diluted count stands in when the front page leaves out a part of the company."""
    cover, diluted = company.facts.cover_shares(), company.diluted_shares()
    recent = cover and cover.value > 0 and company.end - cover.parts[0][1].end < OLD_AFTER
    if diluted and diluted.value <= 0:
        diluted = MISSING
    if recent and (not diluted or 0.7 <= cover.value / diluted.value <= 1.4):
        return cover
    found = MISSING
    if newest_filing:
        filed, _, _, accession, document = newest_filing
        tagged = read_instance(store, company.cik, accession, document)
        found = by_class(tagged, accession, company.cik, filed)
        if found and diluted and found.value < 0.7 * diluted.value:
            whole = _on_balance_sheet(tagged, accession, filed)
            found = whole if whole and 0.8 <= whole.value / diluted.value <= 1.2 else found
    found = found if found and found.value > 0 else cover if recent else MISSING
    if found and (not diluted or found.value >= 0.5 * diluted.value or _wrong_scale(diluted, found)):
        return found
    return diluted


def on_one_scale(diluted, count, cik):
    """The diluted count, unless it can't belong to the same company."""
    return MISSING if diluted and count and cik not in WORTH and _wrong_scale(diluted, count) else diluted
