"""The tagged data inside one filing. It has two things the bulk file leaves out:
figures of filers the bulk file skips, and breakdowns by business segment or share class."""
import re
import xml.etree.ElementTree as ET
from typing import NamedTuple, Optional


class Tagged(NamedTuple):
    family: str  # us-gaap, dei, or the company's own
    label: str
    unit: str
    start: Optional[str]
    end: str
    value: float
    breakdown: tuple  # ((axis, member), ...); empty for the whole company


def _name(tag):
    space, _, local = tag[1:].partition("}")
    family = "us-gaap" if "/us-gaap/" in space else "dei" if "/dei/" in space else "own"
    return family, local


def read_instance(store, cik, accession, document):
    saved = store.saved_tags(cik, accession)
    if saved is not None:
        return saved
    text = store.page(cik, accession, re.sub(r"\.htm$", "_htm.xml", document))
    if not text:
        return []
    try:
        root = ET.fromstring(text)
    except ET.ParseError:  # a few files at the SEC lost the last ">" of a line
        try:
            root = ET.fromstring(re.sub(r"(</[\w:.-]+)[ \t]*\n", r"\1>\n", text))
        except ET.ParseError:
            return []  # as if the filing had no tagged data
    contexts, units = {}, {}
    for c in root.iter("{http://www.xbrl.org/2003/instance}context"):
        instant, start, end = c.find(".//{*}instant"), c.find(".//{*}startDate"), c.find(".//{*}endDate")
        breakdown = tuple(sorted((m.get("dimension").split(":")[-1], m.text.strip().split(":")[-1]) for m in c.iter("{http://xbrl.org/2006/xbrldi}explicitMember")))
        last = (instant if instant is not None else end).text.strip()
        contexts[c.get("id")] = (start.text.strip() if start is not None else None, last, breakdown)
    for u in root.iter("{http://www.xbrl.org/2003/instance}unit"):
        units[u.get("id")] = "/".join(m.text.strip().split(":")[-1] for m in u.iter("{http://www.xbrl.org/2003/instance}measure"))
    found = []
    for item in root:
        context = contexts.get(item.get("contextRef"))
        if context and item.get("unitRef") and item.text and re.fullmatch(r"\s*-?[\d.]+(?:[eE][+-]?\d+)?\s*", item.text):
            family, label = _name(item.tag)
            found.append(Tagged(family, label, units.get(item.get("unitRef"), ""), context[0], context[1], float(item.text), context[2]))
    return found


PARTIES = ("RelatedPartyTransactionsByRelatedPartyAxis", "NonrelatedPartyMember", "RelatedPartyMember")


def whole_company(tagged):
    """The tags of the whole company. Some lines only carry a breakdown that still gives the total: amounts with
    related and unrelated parties apart, or the same amount for a parent and its operating partnership."""
    plain = [t for t in tagged if not t.breakdown]
    known = {(t.label, t.start, t.end) for t in plain}
    split = {}
    for t in tagged:
        if len(t.breakdown) == 1 and (t.label, t.start, t.end) not in known:
            split.setdefault((t.label, t.start, t.end, t.breakdown[0][0]), {})[t.breakdown[0][1]] = t
    for (*_, axis), members in split.items():
        one, total = next(iter(members.values())), None
        if axis == PARTIES[0] and PARTIES[1] in members:
            total = sum(members[name].value for name in PARTIES[1:] if name in members)
        elif axis == "LegalEntityAxis" and len(members) > 1 and len({t.value for t in members.values()}) == 1:
            total = one.value
        if total is not None:
            plain.append(one._replace(value=total, breakdown=()))
    return plain


def missing_filings(store, cik, company_facts, as_of, since):
    """Annual and quarterly reports of the company that the bulk file has nothing from."""
    known = {
        row["accn"]
        for label in ("Assets", "StockholdersEquity", "NetIncomeLoss", "ProfitLoss", "LiabilitiesAndStockholdersEquity")
        for rows in (company_facts or {}).get("facts", {}).get("us-gaap", {}).get(label, {}).get("units", {}).values()
        for row in rows
    }
    return [f for f in store.filings(cik, as_of) if f[0] >= since and f[3] not in known]


def add_missing(store, cik, company_facts, as_of, since):
    """The bulk facts with whole-company figures from missing filings added. Returns (facts, accession numbers added)."""
    added = []
    company_facts = company_facts or {"facts": {}}
    for filed, _, form, accession, document in missing_filings(store, cik, company_facts, as_of, since):
        rows = [t for t in read_instance(store, cik, accession, document) if not t.breakdown and t.family != "own"]
        for t in rows:
            units = company_facts["facts"].setdefault(t.family, {}).setdefault(t.label, {"units": {}})["units"]
            row = {"end": t.end, "val": t.value, "accn": accession, "form": form, "filed": filed}
            if t.start:
                row["start"] = t.start
            units.setdefault(t.unit, []).append(row)
        if rows:
            added.append(accession)
    return company_facts, added
