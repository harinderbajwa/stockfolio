"""Facts exactly as filed, and figures put together from them.

A Figure always remembers its facts, so any number can be traced to the filings it came from.
"""
import datetime as dt
import re
from dataclasses import dataclass, field
from typing import NamedTuple, Optional

FORMS = ("10-K", "10-Q")  # proxy statements repeat figures, sometimes at the wrong scale


def day(text):
    return dt.date.fromisoformat(text).toordinal()


def iso(number):
    return dt.date.fromordinal(number).isoformat()


class Fact(NamedTuple):
    label: str
    unit: str
    start: Optional[int]  # None for a balance on one day
    end: int
    value: float
    form: str
    filed: str
    accession: str

    @property
    def id(self):
        first = iso(self.start) if self.start else ""
        return f"{self.accession}|{self.label}|{first}|{iso(self.end)}"


@dataclass
class Figure:
    value: Optional[float]
    status: str = "read"  # read, estimated or missing
    parts: list = field(default_factory=list)  # (sign, Fact): value = sum of sign * fact
    note: str = ""

    def __bool__(self):
        return self.value is not None


MISSING = Figure(None, "missing")


def add(figures, note=""):
    """Sum of figures, with all their facts."""
    figures = [f for f in figures if f]
    if not figures:
        return MISSING
    status = "estimated" if any(f.status == "estimated" for f in figures) else "read"
    return Figure(sum(f.value for f in figures), status, [p for f in figures for p in f.parts], note or "; ".join(f.note for f in figures if f.note))


class Facts:
    """The facts of one company that were public on one day."""

    def __init__(self, company_facts, as_of):
        self.labels = (company_facts or {}).get("facts", {}).get("us-gaap", {})
        self.cover = (company_facts or {}).get("facts", {}).get("dei", {})
        self.as_of = as_of
        self._flows = {}
        self._history = {}
        self._balances = {}

    def _rows(self, family, label, unit):
        rows = family.get(label, {}).get("units", {}).get(unit, [])
        keep = [r for r in rows if r["filed"] <= self.as_of and r["form"][:4] in FORMS]
        return sorted(keep, key=lambda r: r["filed"])

    def flows(self, label, unit="USD"):
        """{(first day, last day): Fact}; a later filing replaces an earlier one."""
        key = (label, unit)
        if key not in self._flows:
            self._flows[key] = {
                (day(r["start"]), day(r["end"])): Fact(label, unit, day(r["start"]), day(r["end"]), r["val"], r["form"], r["filed"], r["accn"])
                for r in self._rows(self.labels, label, unit) if "start" in r
            }
        return self._flows[key]

    def history(self, label, unit="USD"):
        """{(first day, last day): [(filed, amount), ...]}: every version of a period, oldest first."""
        key = (label, unit)
        if key not in self._history:
            found = {}
            for r in self._rows(self.labels, label, unit):
                if "start" in r:
                    found.setdefault((day(r["start"]), day(r["end"])), []).append((r["filed"], r["val"]))
            self._history[key] = found
        return self._history[key]

    def balances(self, label, unit="USD"):
        """{day: Fact}"""
        key = (label, unit)
        if key not in self._balances:
            self._balances[key] = {
                day(r["end"]): Fact(label, unit, None, day(r["end"]), r["val"], r["form"], r["filed"], r["accn"])
                for r in self._rows(self.labels, label, unit) if "start" not in r
            }
        return self._balances[key]

    def cover_shares(self):
        """Shares outstanding on the front page of the newest report."""
        rows = self._rows(self.cover, "EntityCommonStockSharesOutstanding", "shares")
        if not rows:
            return MISSING
        r = max(rows, key=lambda r: (r["end"], r["filed"]))
        fact = Fact("dei:EntityCommonStockSharesOutstanding", "shares", None, day(r["end"]), r["val"], r["form"], r["filed"], r["accn"])
        return Figure(fact.value, "read", [(1, fact)])

    def first_day(self):
        """First day the company has figures for."""
        found = self.balances("Assets")
        return min(found) if found else None

    def last_balance_day(self):
        found = self.balances("Assets")
        return max(found) if found else None


def twelve_months(flows, end):
    """The 12 months that end near a day: one yearly figure, or year + part of this year - same part of last year,
    or four quarters."""
    yearly = [(abs(e - end), f) for (s, e), f in flows.items() if abs(e - end) <= 10 and 345 <= e - s <= 380]
    if yearly:
        fact = min(yearly, key=lambda x: x[0])[1]
        return Figure(fact.value, "read", [(1, fact)])
    for (s, e), part in sorted(flows.items(), key=lambda x: x[0][0] - x[0][1]):
        if abs(e - end) > 10 or not 80 <= e - s <= 290:
            continue
        year = [f for (a, b), f in flows.items() if abs(b - (s - 1)) <= 10 and 345 <= b - a <= 380]
        before = [f for (a, b), f in flows.items() if abs(a - (s - 365)) <= 12 and abs(b - (e - 365)) <= 12]
        if year and before:
            return Figure(year[0].value + part.value - before[0].value, "read", [(1, year[0]), (1, part), (-1, before[0])])
    quarters = []
    for back in range(4):
        found = [f for (s, e), f in flows.items() if abs(e - (end - 91.3 * back)) <= 12 and 80 <= e - s <= 100]
        if not found:
            return MISSING
        quarters.append((1, found[0]))
    return Figure(sum(f.value for _, f in quarters), "read", quarters)


RESULTS = re.compile("NetIncome|Comprehensive|ProfitLoss|AvailableToCommon")


def same_line(facts, label, end, avoid=()):
    """Amounts another label gives for periods this one leaves out, when both name the same line.

    Companies change labels between reports. Two labels are taken as one line only when they agree on every
    earlier period of the last two years that both cover. Net interest can carry the opposite sign. Labels known
    to mean something else are left out through `avoid`: without tax, profit before and after tax agree too.
    Returns ({period: Fact}, facts to count with the opposite sign)."""
    own = {k: f for k, f in facts.flows(label).items() if k[1] > end - 800 and f.value}
    before_tax = "BeforeIncomeTax" in label
    same = lambda a, b: abs(a - b) <= 0.005 * abs(a)  # later reports round or move a little
    filled, turned = {}, set()
    for other in facts.labels:
        if other == label or other in avoid or not own or before_tax and RESULTS.search(other):
            continue
        theirs = facts.flows(other)
        both = [k for k in own if k in theirs]
        # the newest period comes from the label itself, so the earlier ones decide
        shared = [(own[k].value, theirs[k].value) for k in [k for k in both if k[1] < end - 200] or both]
        # one round amount can be a coincidence
        if not shared or len(shared) == 1 and len(str(abs(int(shared[0][0]))).strip("0")) < 3:
            continue
        expenses = label.startswith("InterestExpense") and other.startswith("InterestExpense")
        if expenses:  # filed as a positive number in one report and a negative one in the next
            shared = [(abs(a), abs(b)) for a, b in shared]
        exact = any(own[k].value == theirs[k].value for k in both) or any(a == b for a, b in shared)
        sign = 1 if exact and all(same(a, b) for a, b in shared) else 0
        if "Interest" in label and "Interest" in other and all(a == -b for a, b in shared):
            recent = [f.value > 0 for k, f in theirs.items() if k[1] > end - 800 and f.value]
            sign = -1 if len(set(recent)) == 1 else 0
        for period, fact in theirs.items() if sign else ():
            if period not in filled:
                filled[period] = fact
                if fact.value < 0 if expenses else sign < 0:
                    turned.add(fact)
    return filled, turned


def total_with_signs(flows, end, turned, note=""):
    """12 months of facts of which some count with the opposite sign; the facts themselves stay as filed."""
    found = twelve_months({k: f._replace(value=-f.value) if f in turned else f for k, f in flows.items()}, end)
    if not found:
        return MISSING
    back = {f._replace(value=-f.value): f for f in turned}
    return Figure(found.value, "read", [(-times, back[f]) if f in back else (times, f) for times, f in found.parts], note)


def twelve_months_of_line(facts, label, end, avoid=()):
    """The 12 months under one label, with help from labels that name the same line."""
    own = facts.flows(label)
    mixed = {f for f in own.values() if f.value < 0} if label.startswith("InterestExpense") else set()
    found = total_with_signs(own, end, mixed)
    if found or not any(abs(e - end) <= 800 for _, e in own):
        return found
    filled, turned = same_line(facts, label, end, avoid)
    return total_with_signs({**filled, **own}, end, turned | mixed, "the company changed labels") if filled else MISSING


def one_quarter(flows, end):
    """The three months that end near a day, taken directly or as the difference of two longer periods."""
    for (s, e), f in flows.items():
        if abs(e - end) <= 8 and 80 <= e - s <= 100:
            return Figure(f.value, "read", [(1, f)])
    for (s, e), long in flows.items():
        if abs(e - end) <= 8 and e - s > 150:
            for (a, b), short in flows.items():
                if abs(a - s) <= 3 and 80 <= e - b <= 100:
                    return Figure(long.value - short.value, "read", [(1, long), (-1, short)])
    return MISSING


def balance_on(balances, end):
    near = [(abs(e - end), f) for e, f in balances.items() if abs(e - end) <= 10]
    if not near:
        return MISSING
    fact = min(near, key=lambda x: x[0])[1]
    return Figure(fact.value, "read", [(1, fact)])
