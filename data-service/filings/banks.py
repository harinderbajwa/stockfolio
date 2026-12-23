"""Common equity tier 1 (CET1) ratio of a bank, read from the capital table in its own filing.

The table shows the listed company and the bank it owns next to each other. Only the listed company counts,
because its bank can look safer than it is. The bulk file leaves this table out, so it is read from the single filing.
"""
import re
from datetime import date

from .facts import MISSING, Fact, Figure
from .instance import read_instance

CET1 = re.compile(r"cet_?(1|one)|common\w*tier_?(1|one|i)|tier_?(1|one|i)\w*common|commonequitycapitalto", re.I)
TIER1 = re.compile(r"^TierOneRiskBasedCapital(ToRiskWeightedAssets\w*)?$|^TierOneRiskAdjustedCapital(ToRiskWeightedAssets)?$", re.I)
RATIO = re.compile(r"ratio|to\w*assets", re.I)
RULE = re.compile(r"requir|minim|accumulated|buffer|wellcap|excess|adequacy|phase|adjust|deduct|percentageof|increase|target|average", re.I)  # what the rules ask for, not what the bank has
NOT_ACTUAL = re.compile(r"minimum|maximum|wellcapital|preferred|trust[ivx]*member$|range|required|buffer|scenario|proforma", re.I)
PARENT = re.compile(r"^(parent(company)?|consolidated\w*|company|corporation|corporate|holdingcompany|bankholdingcompan\w+|registrant|federalreserveboard)(member)?$", re.I)
BANK = re.compile(r"bank(?!corp|shares|ing)|subsidiar|savings|trustco", re.I)
MINIMUMS = (0.025, 0.045, 0.065, 0.07)  # some filings put what the rules ask for under the label of the ratio itself
APPROACH = re.compile(r"standardized|advanced|transitional|basel", re.I)
LEVERAGE_ONLY = "a small bank that may report only its leverage ratio"
UNCLEAR = "the filing shows one table and does not say whether it is the company's or its bank's"
OLDEST = 400  # days; many banks only print the table once a year


def _words(name):
    name = re.sub(r"([a-z])([A-Z])", r"\1 \2", name.replace("&", " and "))
    words = re.findall(r"[a-z0-9]+", name.lower())
    short = {"corporation": "corp", "incorporated": "inc", "company": "co", "financial": "fin", "bancshares": "bcshs", "bankshares": "bcshs"}
    return "".join(short.get(w, w) for w in words if w not in ("inc", "the", "member", "of", "new", "de", "md", "pa"))


def _whose(breakdown, name):
    """'parent', 'whole' (nothing said) or the name of another part, such as the bank below the listed company."""
    said = [member for _, member in breakdown if not APPROACH.search(member) and not CET1.search(member) and not re.fullmatch("actualmember", member, re.I)]
    if not said:
        return "whole"
    if all(PARENT.match(m) or _words(re.sub("Member$", "", m)) == _words(name) for m in said):
        return "parent"
    return " ".join(said)


def capital_ratio(tagged, name):
    """(ratio, facts used, note) from the tags of one filing for its newest day."""
    tables = {}
    for t in tagged:
        members = " ".join(m for _, m in t.breakdown)
        if RULE.search(t.label) or NOT_ACTUAL.search(members):
            continue
        common = bool(CET1.search(t.label)) or bool(CET1.search(members) and re.search("capital", t.label, re.I))
        if not common and not TIER1.match(t.label) or t.start:
            continue
        if 1.5 < t.value < 100 and RATIO.search(t.label):  # filed as 13.4 instead of 0.134
            t = t._replace(value=t.value / 100)
        is_ratio = 0.02 < t.value < 1.5 and bool(RATIO.search(t.label))
        if not is_ratio and t.value < 1e6 or common and t.value in MINIMUMS:
            continue
        way = next((m for _, m in t.breakdown if APPROACH.search(m)), "")
        cell = ("common " if common else "tier 1 ") + ("ratio" if is_ratio else "amount")
        tables.setdefault(t.end, {}).setdefault(_whose(t.breakdown, name), {}).setdefault(way, {}).setdefault(cell, t)
    for end in sorted(tables, reverse=True):
        parts = tables[end]
        ours = parts.get("parent") or parts.get("whole")
        others = [w for w in parts if w not in ("parent", "whole")]
        company = [w for w in others if not BANK.search(w)]
        if len(company) > 1:  # there is more than a bank below the listed company
            company = [w for w in company if _words(name).startswith(_words(w))]
        if not ours and len(company) == 1 and len(others) > 1 and any(BANK.search(w) for w in others):  # the listed company next to its bank
            ours = parts[company[0]]
        if list(parts) == ["whole"] and not re.search(r"\bbank\b|national association", name, re.I):
            return None, [], UNCLEAR
        if not ours:
            if others:
                return None, [], "only given for " + ", ".join(sorted(others))
            continue
        found = []
        for cells in ours.values():
            ratio, tier1 = cells.get("common ratio"), cells.get("tier 1 ratio")
            amount, whole = cells.get("common amount"), cells.get("tier 1 amount")
            worked_out = tier1.value * amount.value / whole.value if tier1 and amount and whole else None
            if ratio and tier1 and ratio.value > tier1.value + 0.0006:
                return None, [], "contradicts the tier 1 ratio"
            if ratio and worked_out and abs(ratio.value - worked_out) > 0.004:
                return None, [], "contradicts the amounts"
            if ratio:
                found.append((ratio.value, [ratio], ""))
            elif worked_out and worked_out <= tier1.value + 0.0006:
                found.append((worked_out, [tier1, amount, whole], "worked out from the tier 1 ratio and the amounts"))
        if found:  # the largest banks calculate it in two ways, and the lower one binds them
            return min(found, key=lambda f: f[0])
    leverage = any(re.search("leverage", t.label, re.I) and not RULE.search(t.label.replace("Average", "")) for t in tagged)
    return None, [], LEVERAGE_ONLY if leverage and not tables else ""


def read_capital(store, cik, name, reports, end):
    """The newest ratio in the newest report or, because many quarterly reports leave the table out, the last annual one."""
    note = ""
    annual = [r for r in reports if r[2] == "10-K"][:1]
    for filed, _, form, accession, document in reports[:1] + [r for r in annual if r != reports[0]]:
        value, used, said = capital_ratio(read_instance(store, cik, accession, document), name)
        if value and end - date.fromisoformat(used[0].end).toordinal() <= OLDEST:
            facts = [Fact(t.label, "ratio" if t.value < 1.5 else "USD", None, date.fromisoformat(t.end).toordinal(), t.value, form, filed, accession) for t in used]
            times = [1] if len(facts) == 1 else [facts[1].value / facts[2].value, 0, 0]
            day = "" if used[0].end == date.fromordinal(end).isoformat() else "as of " + used[0].end
            return Figure(value, "estimated" if said else "read", list(zip(times, facts)), "; ".join(filter(None, [said, day])))
        note = note or said
    return Figure(None, "missing", [], note) if note else MISSING
