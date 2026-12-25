"""Three groups instead of a letter, for banks, insurers and real estate trusts: top, middle or bottom among companies of
their kind. Their letters did not pass our tests. This did, with the average of two years' scores and without the price.

Tested on 2013 to 2024 with companies that failed later included; plan, marks and results are in the README."""
from statistics import mean

from .model import FACTORS, WITH_LETTER
from .scoring import places, rate

KINDS = ("bank", "insurer", "reit")
TOP, BOTTOM = 70, 30  # places where the outer groups begin
WITHOUT_PRICES = {f: w for f, w in FACTORS.items() if f != "Valuation"}
INSURER = ("return on equity", "return on assets", "equity / assets", "growth of equity")
ENOUGH = 3  # of the four figures of an insurer


def insurer_parts(now):
    """{company: {figure: place}} from {company: (net income, equity, assets, equity a year before)}."""
    found = {name: {} for name in INSURER}
    for id, (income, equity, assets, old) in now.items():
        if income is not None and equity and equity > 0:
            found["return on equity"][id] = income / equity
        if income is not None and assets:
            found["return on assets"][id] = income / assets
        if equity and assets:
            found["equity / assets"][id] = equity / assets
        if equity and old and old > 0:
            found["growth of equity"][id] = equity / old - 1
    placed = {name: places(values) for name, values in found.items() if values}
    return {id: {name: p[id] for name, p in placed.items() if id in p} for id in now}


def insurer_scores(now):
    return {id: mean(parts.values()) for id, parts in insurer_parts(now).items() if len(parts) >= ENOUGH}


def grouped(now, before):
    """{company: group} by the average of two years' scores. A company without one of them gets none."""
    placed = places({id: (value + before[id]) / 2 for id, value in now.items() if id in before})
    return {id: "top" if p > TOP else "bottom" if p <= BOTTOM else "middle" for id, p in placed.items()}


def _basics(companies):
    get = lambda c, name, years=0: c.more["figures"].get((name, years))
    return {c.id: (get(c, "net_income"), get(c, "equity"), c.assets, get(c, "equity", 1)) for c in companies if c.kind == "insurer"}


def groups(companies, before):
    """{company: (group, {part: place})} from the companies now and a year before."""
    found = {}
    now, then = (rate(cs, WITHOUT_PRICES) for cs in (companies, before))
    for kind in ("bank", "reit"):
        # a letter is there only when enough of the figures are
        scores = [{c.id: r.scores[c.id] for c in r.companies if c.kind == kind and r.status[c.id] in WITH_LETTER} for r in (now, then)]
        found |= {id: (g, {f: now.factors[id][f] for f in WITHOUT_PRICES}) for id, g in grouped(*scores).items()}
    a, b = map(_basics, (companies, before))
    parts = insurer_parts(a)
    return found | {id: (g, parts[id]) for id, g in grouped(insurer_scores(a), insurer_scores(b)).items()}
