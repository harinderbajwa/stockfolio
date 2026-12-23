"""Company ratios. Every ratio keeps the figures it was made from, and every figure its filings.

A ratio is only given when it means something: no profit margin on almost no sales, no growth across a
large takeover, no interest coverage without debt. Otherwise it carries the reason it is empty.
"""
from dataclasses import dataclass, field
from statistics import stdev
from typing import Optional

from .facts import MISSING
from .printed import LINES

VALID = "valid"
NOT_REPORTED = "not reported"  # the company never uses a label for a figure it needs
NOT_EXTRACTED = "not extracted"  # it does, but the figure could not be read for this period
OTHER_BASIS = "reported on another basis"  # cost of sales before depreciation or for a part of the business, or a year with a business that was sold since
SHORT_HISTORY = "insufficient history"
NO_MEANING = "ratio has no meaning"
CHECK = "held for checking"  # outside the range that is believable
NO_DEBT = "not applicable: no debt"
MIXED = "lending business mixed in"  # debt is known for the maker alone, profit and assets are not

SMALL_SALES = 1e7
YEARS_FOR_SWING = 4


@dataclass
class Ratio:
    name: str
    value: Optional[float]
    status: str
    uses: list = field(default_factory=list)  # (figure name, years ago)
    raw: Optional[float] = None  # before it was limited to the range shown


class Inputs:
    """Figures of one company, read once, with a record of which were used."""

    def __init__(self, company, readers):
        self.company = company
        self.readers = readers  # name -> function(years ago) -> Figure
        self.kept = {}
        self.owns_lender = False  # see lenders.py
        self.counts_direct_owners = False  # the share count holds classes that own part of the business, not of the listed company

    def figure(self, name, years_ago=0):
        key = (name, years_ago)
        if key not in self.kept:
            self.kept[key] = self.readers[name](years_ago)
        return self.kept[key]


class Need(Exception):
    pass


class _Reader:
    """Hands out numbers and notes which ones were asked for; a missing one stops the ratio."""

    def __init__(self, inputs):
        self.inputs, self.uses, self.missing = inputs, [], None

    def maybe(self, name, years_ago=0):
        value = self.inputs.figure(name, years_ago).value
        if value is not None and (name, years_ago) not in self.uses:
            self.uses.append((name, years_ago))
        return value

    def __call__(self, name, years_ago=0):
        value = self.maybe(name, years_ago)
        if value is None:
            self.missing = (name, years_ago)
            raise Need(name)
        return value

    def or_zero(self, name, years_ago=0):
        return self.maybe(name, years_ago) or 0

    # figures put together from others
    def operating(self, years_ago=0, with_impairments=True):
        found = self.maybe("operating_income", years_ago)
        if found is None:
            found = self("pretax_income", years_ago) + self.or_zero("interest", years_ago)
        return found + (max(self.or_zero("impairments", years_ago), 0) if with_impairments else 0)

    def cash(self):
        return self.or_zero("cash") + self.or_zero("short_term_investments")

    def tax_rate(self):
        pretax, tax = self.maybe("pretax_income"), self.maybe("income_tax")
        return min(max(tax / pretax, 0), 0.35) if pretax and pretax > 0 and tax is not None else 0.21

    def ebitda(self):
        return self.operating() + self("depreciation")

    def free_cash_flow(self):
        return self("operating_cash_flow") - self("capital_spending")

    def gross_profit(self):
        found = self.maybe("gross_profit")
        return found if found is not None else self("sales") - self("cost_of_sales")

    def profit_for_price(self):
        """When the market value counts the shares of owners who hold their part directly in the business, so must the profit."""
        return self.profit("whole_net_income" if self.inputs.counts_direct_owners else "net_income")

    def profit(self, net_income="net_income"):
        """Net income, unless a one-off gain lifts it far above operating profit; then operating profit after tax."""
        net = self(net_income)
        try:
            operating = self.operating(with_impairments=False)
        except Need:
            self.missing = None
            return net
        return operating * (1 - self.tax_rate()) if operating > 0 and net > 1.2 * operating else net

    def enterprise_value(self):
        return self("market_value") + self("debt") - self.cash()

    def tangible_equity(self):
        return self("equity") - self.or_zero("preferred_stock") - self.or_zero("goodwill") - self.or_zero("other_intangibles")

    def ffo(self, years_ago=0):
        return self("net_income", years_ago) + self("depreciation", years_ago) - self.or_zero("property_gains", years_ago)

    def takeover(self):
        """A purchase or spin-off this large makes one year not comparable with the next."""
        before = self("assets", 1)
        return abs(self.or_zero("goodwill") - self.or_zero("goodwill", 1)) > 0.2 * before or abs(self.or_zero("acquisitions")) > 0.25 * before


class Refuse(Exception):
    def __init__(self, reason):
        self.reason = reason


def _over(top, bottom, fine=None):
    if not (bottom > 0 if fine is None else fine):
        raise Refuse(NO_MEANING)
    return top / bottom


def _limit(value, low, high):
    return min(max(value, low), high)


def _comparable(r):
    if r.takeover():
        raise Refuse(NO_MEANING)


def _sales_growth(r):
    _comparable(r)
    now, before = r("sales"), r("sales", 1)
    return _over(now - before, before, before > SMALL_SALES)


def _sales_growth_3(r):
    now, before = r("sales"), r("sales", 3)
    _comparable(r)
    if r.inputs.company.sales_shown_anew(3):  # the older year still holds what was sold since
        raise Refuse(OTHER_BASIS)
    if before <= SMALL_SALES or now <= 0:
        raise Refuse(NO_MEANING)
    return (now / before) ** (1 / 3) - 1


def _operating_growth(r):
    _comparable(r)
    return _over(r.operating() - r.operating(1), r("assets", 1))


def _per_share_growth(r):
    now, before = r("diluted_shares"), r("diluted_shares", 3)
    if now <= 0 or before <= 0:
        raise Refuse(NO_MEANING)
    return _over((r("net_income") / now - r("net_income", 3) / before) * before, r("assets", 3))


def _ffo_growth(r):
    _comparable(r)
    now, before = r("diluted_shares"), r("diluted_shares", 1)
    if now <= 0 or before <= 0:
        raise Refuse(NO_MEANING)
    return _over((r.ffo() / now - r.ffo(1) / before) * before, r("assets", 1))


def _return_on_capital(r):
    capital = r("debt") + r("equity") - r.cash()
    return _over(r.operating() * (1 - r.tax_rate()), capital, capital > 0.1 * r("assets"))


def _coverage(r):
    if r("debt") == 0:
        raise Refuse(NO_DEBT)
    interest = r("interest")
    raw = _over(r.operating(), interest)
    return _limit(raw, -20, 50), raw


def _net_debt(r):
    net, earned = r("debt") - r.cash(), r.ebitda()
    if earned <= 0:
        if net <= 0:
            raise Refuse(NO_MEANING)
        return 15, None  # owes money and earns nothing: the worst value shown
    return _limit(net / earned, -5, 15), net / earned


def _cash_to_debt(r):
    if r("debt") == 0:
        raise Refuse(NO_DEBT)
    raw = r("operating_cash_flow") / r("debt")
    return _limit(raw, -2, 3), raw


def _swing(r):
    margins = []
    for years_ago in range(6):
        sales = r.maybe("sales", years_ago)
        if sales and sales > SMALL_SALES:
            try:
                margins.append(_limit(r.operating(years_ago) / sales, -3, 1))
            except Need:
                pass
    if len(margins) < YEARS_FOR_SWING:
        r.missing = r.missing or ("sales", YEARS_FOR_SWING - 1)
        raise Need("margins")
    return stdev(margins)


def _new_shares(r):
    now, before = r("diluted_shares"), r("diluted_shares", 1)
    return _over(now - before, before)


def _cash_backing(r):
    net = r("net_income")
    return _over(r.free_cash_flow(), net, net > 0.02 * r("assets"))


def _enterprise(top):
    def ratio(r):
        value = r.enterprise_value()
        return _over(top(r), value, value > 0.05 * r("market_value"))
    return ratio


def _of_assets(top):
    return lambda r: _over(top(r), r("assets"))


def _of_price(top):
    return lambda r: _over(top(r), r("market_value"))


# name: (formula, lowest and highest believable value, years of history needed)
COMMON = {
    "earnings / price": (_of_price(_Reader.profit_for_price), -3, 0.5, 0),
    "free cash flow / price": (_of_price(_Reader.free_cash_flow), -3, 0.6, 0),
    "EBITDA / enterprise value": (_enterprise(_Reader.ebitda), -3, 0.8, 0),
    "sales / enterprise value": (_enterprise(lambda r: r("sales")), 0, 20, 0),
    "sales growth, 1 year": (_sales_growth, -1, 10, 1),
    "sales growth a year, 3 years": (_sales_growth_3, -1, 3, 3),
    "operating profit growth, 1 year, to assets": (_operating_growth, -2, 2, 1),
    "earnings per share growth, 3 years, to assets": (_per_share_growth, -3, 6, 3),
    "return on invested capital": (_return_on_capital, -3, 3, 0),
    "operating margin": (lambda r: _over(r.operating(), r("sales"), r("sales") > SMALL_SALES), -10, 0.95, 0),
    "gross profit / assets": (_of_assets(_Reader.gross_profit), -1, 4, 0),
    "return on assets": (_of_assets(_Reader.profit), -3, 1, 0),
    "debt / assets": (_of_assets(lambda r: r("debt")), 0, 3, 0),
    "interest coverage": (_coverage, -20, 50, 0),
    "net debt / EBITDA": (_net_debt, -5, 15, 0),
    "current ratio": (lambda r: _over(r("current_assets"), r("current_liabilities")), 0, 60, 0),
    "cash flow / debt": (_cash_to_debt, -2, 3, 0),
    "profit not backed by cash, to assets": (_of_assets(lambda r: r("net_income") - r("operating_cash_flow")), -1, 1, 0),
    "swing in operating margin": (_swing, 0, 3, YEARS_FOR_SWING - 1),
    "new shares issued, 1 year": (_new_shares, -0.6, 3, 1),
    "free cash flow / profit": (_cash_backing, -20, 20, 0),
}
BANK = {
    "tangible book / price": (_of_price(_Reader.tangible_equity), -1, 5, 0),
    "return on equity": (lambda r: _over(r("net_income"), r("equity"), r("equity") > 0.04 * r("assets")), -1, 0.6, 0),
    "cost / income": (lambda r: _over(r("noninterest_expense"), r("sales")), 0.1, 3, 0),
    "net interest income / assets": (_of_assets(lambda r: r("net_interest_income")), 0, 0.15, 0),
    "tangible equity / assets": (_of_assets(_Reader.tangible_equity), -0.1, 0.6, 0),
    "CET1 ratio": (lambda r: r("cet1_ratio"), 0.03, 0.6, 0),
    "deposits / assets": (_of_assets(lambda r: r("deposits")), 0, 1, 0),
    "loan loss charge / assets": (_of_assets(lambda r: r("credit_provision")), -0.02, 0.1, 0),
}
REIT = {
    "estimated FFO / price": (_of_price(_Reader.ffo), -1, 0.5, 0),
    "estimated FFO / assets": (_of_assets(_Reader.ffo), -1, 0.5, 0),
    "estimated FFO per share growth, 1 year, to assets": (_ffo_growth, -1, 1, 1),
}
FOR_BANKS = ["earnings / price", "sales growth, 1 year", "sales growth a year, 3 years", "earnings per share growth, 3 years, to assets", "return on assets", "new shares issued, 1 year"]
FOR_REITS = ["EBITDA / enterprise value", "sales growth, 1 year", "sales growth a year, 3 years", "operating margin", "debt / assets", "interest coverage", "net debt / EBITDA", "new shares issued, 1 year", "swing in operating margin"]


def formulas(kind):
    if kind == "bank":
        return {**{n: COMMON[n] for n in FOR_BANKS}, **BANK}
    if kind == "reit":
        return {**{n: COMMON[n] for n in FOR_REITS}, **REIT}
    return COMMON


def why_missing(inputs, missing, years):
    """The reason a figure is empty, told apart so that a gap of ours never reads as a gap of the company."""
    name, years_ago = missing
    first = inputs.company.facts.first_day()
    needed = inputs.company.end - round(365.25 * max(years, years_ago)) - 330
    if first is not None and first > needed + 30:
        return SHORT_HISTORY
    if name == "market_value":
        return NOT_EXTRACTED
    if name == "debt":  # debt.py already told signs of debt from no trace of it
        return NOT_REPORTED if inputs.company.debt_status == "DEBT_NOT_REPORTED" else NOT_EXTRACTED
    company = inputs.company
    if missing in company.mixed:
        return OTHER_BASIS
    if name == "cet1_ratio":
        return NOT_REPORTED if company.reports_only_leverage else NOT_EXTRACTED
    if name == "cost_of_sales" and (company.costs_without_wear or company.costs_in_part or company.cost_without_wear() and not company.has_label(name)):
        return OTHER_BASIS
    if name == "sales" and years_ago == 0 and company.prints.get("sales") is False:
        return NOT_REPORTED  # drug developers can have sales in one year and none in the next
    # a page that was not found can't show that a line is not there
    if company.has_label(name) or company.prints.get(name, name in LINES):
        return NOT_EXTRACTED
    return NOT_REPORTED


def ratios(inputs, kind):
    found = _ratios(inputs, kind)
    if inputs.owns_lender:
        found = [Ratio(r.name, None, MIXED, r.uses) if ("debt", 0) in r.uses else r for r in found]
    return found


def _ratios(inputs, kind):
    found = []
    for name, (formula, low, high, years) in formulas(kind).items():
        reader = _Reader(inputs)
        try:
            value = formula(reader)
            raw = value
            if isinstance(value, tuple):
                value, raw = value
            found.append(Ratio(name, value, VALID if low <= value <= high else CHECK, reader.uses, raw))
        except Refuse as refusal:
            found.append(Ratio(name, None, refusal.reason, reader.uses))
        except Need:
            found.append(Ratio(name, None, why_missing(inputs, reader.missing, years), reader.uses + [reader.missing]))
    return found
