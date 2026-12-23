"""Warnings and questions that stand next to a letter and never change it."""
from statistics import mean, median

from filings.facts import Figure, MISSING
from filings.ratios import COMMON, SMALL_SALES, Inputs, Need, Refuse, _Reader

from .model import ENOUGH_PEERS, FACTORS, LETTERS, RATIOS
from .scoring import VALID, Company, _levels, factor_scores, letters, places, rank, score

UNKNOWN = "Cannot judge"
YEARS_FOR_NORMAL = 5  # yearly margins needed, out of ten
USE_PROFIT_TODAY = {
    "earnings / price", "free cash flow / price", "EBITDA / enterprise value", "return on invested capital", "operating margin", "return on assets",
    "interest coverage", "net debt / EBITDA", "cash flow / debt", "profit not backed by cash, to assets", "free cash flow / profit",
}
CHEAPER = 25  # places a valuation has to lose


def _figure(c, name, years=0):
    return c.more["figures"].get((name, years))


def _operating(c, years):
    found = _figure(c, "operating_income", years)
    if found is None:
        pretax = _figure(c, "pretax_income", years)
        found = None if pretax is None else pretax + (_figure(c, "interest", years) or 0)
    return found


def margins(c):
    """{years ago: operating margin before write-downs}"""
    found = {}
    for years in range(10):
        sales, earned = _figure(c, "sales", years), _operating(c, years)
        if sales and sales > SMALL_SALES and earned is not None:
            found[years] = (earned + max(_figure(c, "impairments", years) or 0, 0)) / sales
    return found


def normal_margin(c):
    known = margins(c)
    return median(known.values()) if len(known) >= YEARS_FOR_NORMAL and 0 in known else None


def profit(c):
    m = margins(c)
    past = [m[y] for y in range(1, 6) if y in m]
    usual = mean(past) if len(past) >= 3 else None
    losses = sum(m.get(y, 0) < 0 for y in (1, 2, 3))
    sales = [c.more["quarters"].get(("sales", q)) for q in range(4)]
    if 0 not in m:
        return UNKNOWN
    if m[0] <= 0:
        return "Not profitable"
    if all(s is not None and s >= 0 for s in sales) and sum(sales) and max(sales) > 0.5 * sum(sales):
        return "Rests on one quarter"
    if losses >= 2 or usual is None and m.get(1, 0) < 0:
        return "Newly profitable"
    if usual is None:
        return UNKNOWN
    return "Far above its past" if m[0] > 1.5 * usual and m[0] - usual > 0.05 else "In line with its past"


def balance_sheet(c):
    """(flag, reasons)"""
    r = _Reader(_inputs(c, {}))
    f = lambda name: _figure(c, name)
    cash = r.cash()
    earned = _operating(c, 0)
    earned = None if earned is None else earned + max(f("impairments") or 0, 0)
    ebitda = None if earned is None or f("depreciation") is None else earned + f("depreciation")
    flows, debt = f("operating_cash_flow"), f("debt")
    spent = None if flows is None else flows - (f("capital_spending") or 0)
    found = []
    if (f("equity") or 0) < 0:
        found.append("negative equity")
    if f("interest") and f("interest") > 0 and earned is not None and earned < 1.5 * f("interest") and (debt or 0) > 0.05 * c.assets:
        found.append("interest not covered")
    if flows is not None and flows < 0 and cash < -spent:
        found.append("cash for under a year")
    if f("current_assets") is not None and f("current_liabilities") and f("current_assets") < 0.8 * f("current_liabilities") and flows is not None and flows < 0.1 * (debt or 0):
        found.append("bills above short-term assets")
    if debt is not None and ebitda is not None and debt - cash > 6 * max(ebitda, 0) and debt > cash:
        found.append("debt over 6 times EBITDA")
    if not found:
        return (UNKNOWN if debt is None else "No flag"), []
    return ("High" if len(found) >= 2 or "cash for under a year" in found else "Watch"), found


def trend(c):
    """Quarterly margins against the same quarter a year earlier."""
    q = c.more["quarters"]
    m = {}
    for back in range(8):
        sales, earned = q.get(("sales", back)), q.get(("operating_income", back))
        if earned is None and q.get(("pretax_income", back)) is not None:
            earned = q[("pretax_income", back)] + abs(q.get(("interest_expense", back)) or 0)
        if sales and sales > 2e6 and earned is not None:
            m[back] = earned / sales
    if not {0, 1, 4, 5} <= set(m):
        return UNKNOWN
    now, before = 100 * (m[0] - m[4]), 100 * (m[1] - m[5])
    if now < -2:
        return "Margins falling faster" if before < -1 and now < before - 1 else "Margins falling"
    return "Margins rising" if now > 2 else "Little change"


class _Known:
    """Stands in for a company of the data service when ratios are worked out again from its saved figures."""
    end = 0
    mixed = frozenset()

    def sales_shown_anew(self, years):
        return False


def _inputs(c, changed):
    def read(name):
        def figure(years):
            value = changed.get((name, years), _figure(c, name, years))
            return MISSING if value is None else Figure(value)
        return figure
    names = {n for n, _ in c.more["figures"]} | {n for n, _ in changed}
    inputs = Inputs(_Known(), _Readers(read, names))
    inputs.counts_direct_owners = c.more["direct_owners"]
    return inputs


class _Readers(dict):
    def __init__(self, read, names):
        super().__init__({n: read(n) for n in names})

    def __missing__(self, name):
        return lambda years: MISSING


def on_normal_margin(c):
    """The company with today's sales at its own middle margin of 5 to 10 years, or the same company when there is none.

    A stress test, not a forecast: some companies change for good."""
    normal = normal_margin(c) if c.kind == "standard" else None
    if normal is None:
        return c
    sales = _figure(c, "sales")
    today = margins(c)[0] * sales
    tax = _Reader(_inputs(c, {})).tax_rate()
    less = (today - normal * sales) * (1 - tax)
    moved = {("operating_income", 0): normal * sales, ("impairments", 0): 0}
    for name in ("net_income", "whole_net_income", "operating_cash_flow"):
        if _figure(c, name) is not None:
            moved[(name, 0)] = _figure(c, name) - less
    inputs = _inputs(c, moved)
    again = dict(c.ratios)
    for name, (formula, low, high, _) in COMMON.items():
        if name not in USE_PROFIT_TODAY:
            continue
        try:
            value = formula(_Reader(inputs))
            value = value[0] if isinstance(value, tuple) else value
            again[name] = (value, VALID) if low <= value <= high else (None, "held for checking")
        except Refuse as refusal:
            again[name] = (None, refusal.reason)
        except Need:
            pass
    return Company(c.id, c.ticker, c.kind, c.sic, c.assets, again, c.first_day, c.period_end, c.more)


def valuations(companies):
    """{company: (place now, on its normal margin, on its average profit)} by operating profit over enterprise value."""
    now, usual, average = {}, {}, {}
    ours = [c for c in companies if c.kind == "standard"]
    for c in ours:
        worth, debt = _figure(c, "market_value"), _figure(c, "debt")
        normal = normal_margin(c)
        if worth is None or debt is None or normal is None:
            continue
        value = worth + debt - (_figure(c, "cash") or 0) - (_figure(c, "short_term_investments") or 0)
        if value <= 0.05 * worth:
            continue
        sales = _figure(c, "sales")
        now[c.id], usual[c.id] = margins(c)[0] * sales / value, normal * sales / value
        earned = [e for e in (_operating(c, y) for y in range(10)) if e is not None]
        if len(earned) >= YEARS_FOR_NORMAL:
            average[c.id] = mean(earned) / value
    levels = _levels(ours)
    seen = [_closest(v, ours, levels) for v in (now, usual, average)]
    return {c.id: tuple(s.get(c.id) for s in seen) for c in ours}


def _closest(values, companies, levels):
    found = {}
    for level, group_of in levels:
        groups = {}
        for id, v in values.items():
            groups.setdefault(group_of[id], {})[id] = v
        for inside in groups.values():
            if len(inside) >= ENOUGH_PEERS:
                found.update({i: p for i, p in places(inside).items() if i not in found})
    return found


def cheapness(now, usual, average):
    if now is None or usual is None:
        return UNKNOWN
    if now >= 50 and now - usual >= CHEAPER:
        return "Cheap only on today's margin"
    if usual - now >= CHEAPER:
        return "Cheaper on normal margins"
    if now >= 50 and average is not None and now - average >= CHEAPER:
        return "Cheap only if today's sales last"
    return "Holds on normal margins"


def scenarios(rated):
    """{method: {company: (score, letter, place)}} for other reasonable ways to work out the same rating."""
    cs, factors = rated.companies, rated.factors
    ways = {"base": rated.scores}
    of = lambda fs, weights=FACTORS: {c.id: score(fs[c.id], weights) for c in cs if c.kind in RATIOS}
    ways["equal weights"] = of(factors, dict.fromkeys(FACTORS, 1))
    ways["industry without size"] = of(factor_scores(cs, rank(cs, by_size=False)))
    ways["whole market"] = of(factor_scores(cs, rank(cs, only_level="all")))
    ways["middle instead of average"] = of(factor_scores(cs, rated.ranks, median))
    stressed = [on_normal_margin(c) for c in cs]
    again = factor_scores(stressed, rank(stressed))
    for c in cs:
        if c.kind != "standard":
            again[c.id] = factors[c.id]
        else:  # growth in profit has no meaning at a made-up margin
            known = [p for p in (rated.ranks[c.id][n].place for n in RATIOS["standard"]["Growth"][:2]) if p is not None]
            again[c.id]["Growth"] = mean(known) if known else None
    ways["normal margins"] = of(again)
    for left_out in FACTORS:
        ways[f"without {left_out.lower()}"] = of(factors, {f: w for f, w in FACTORS.items() if f != left_out})
    found = {}
    for name, scores in ways.items():
        got = letters(scores, cs, rated.reference)
        found[name] = {i: (scores[i], *got[i]) for i in got}
    return found


def steadiness(id, ways):
    """How the letter moves under the other methods: (word, lowest letter, highest letter)."""
    own = LETTERS.index(ways["base"][id][1])
    others = [LETTERS.index(w[id][1]) for name, w in ways.items() if name != "base" and id in w]
    if not others:
        return UNKNOWN, None, None
    same, far = sum(o == own for o in others) / len(others), max(abs(o - own) for o in others)
    word = "Steady" if same >= 0.7 and far <= 1 else "Fragile" if far >= 2 else "Some change"
    return word, LETTERS[min(others + [own])], LETTERS[max(others + [own])]
