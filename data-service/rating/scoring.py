"""From ratios to letters. Three numbers stay apart: a ratio's place among comparable companies, the average of those
places (the score), and the company's place by score among companies of its kind (which gives the letter)."""
import csv
from bisect import bisect_left, bisect_right
from dataclasses import dataclass, field
from datetime import date
from functools import lru_cache
from pathlib import Path
from statistics import mean, median
from typing import NamedTuple, Optional

from .model import (
    BIG_BANK, CORE, ENOUGH_PEERS, FACTORS, FULL_COVERAGE, LEAST_COVERAGE, LETTERS, LIMITED, LOWER_IS_BETTER, MIDDLE, NO_DEBT, NOT_ENOUGH,
    NOT_RATED, PARTIAL, RATIOS, SHARES, SUFFICIENT, YEARS_OF_HISTORY,
)

VALID = "valid"


@dataclass
class Company:
    id: int
    ticker: str
    kind: str
    sic: int
    assets: float
    ratios: dict  # name -> (value, status)
    first_day: str = ""
    period_end: str = ""
    more: dict = field(default_factory=dict)

    @property
    def industry(self):
        return industry(self.sic, 49)

    @property
    def sector(self):
        return industry(self.sic, 12)

    @property
    def young(self):
        if not self.first_day or not self.period_end:
            return True
        return (date.fromisoformat(self.period_end) - date.fromisoformat(self.first_day)).days < round(365.25 * YEARS_OF_HISTORY)


class Rank(NamedTuple):
    place: Optional[float]  # 0 to 100, higher is better
    group: str
    level: str
    size: int  # companies in the group
    valid: int  # of those, with a valid value
    first_choice: bool


@lru_cache(None)
def _industry_table():
    with open(Path(__file__).with_name("industries.csv")) as file:
        return [(int(r["groups"]), int(r["first"]), int(r["last"]), r["name"]) for r in csv.DictReader(file)]


@lru_cache(None)
def industry(sic, groups):
    """Kenneth French's 49 industries or 12 sectors for an SEC industry code."""
    return next((name for n, first, last, name in _industry_table() if n == groups and first <= sic <= last), "Other")


def _levels(companies, by_size=True):
    """[(level, {company: group})], closest comparison first."""
    middle = {}
    for c in companies:
        middle.setdefault((c.kind, c.industry), []).append(c.assets)
    middle = {k: median(v) for k, v in middle.items()}

    def near(c):
        if c.kind == "bank":
            return "Banks above $50 billion" if c.assets >= BIG_BANK else "Banks below $50 billion"
        return f"{c.industry}, {'larger' if c.assets >= middle[(c.kind, c.industry)] else 'smaller'} half"
    whole = {"bank": "All banks", "reit": "All REITs"}
    levels = [("industry and size", near)] if by_size else []
    levels += [("industry", lambda c: whole.get(c.kind, c.industry)), ("sector", lambda c: whole.get(c.kind, f"{c.sector} sector")), ("all", lambda c: whole.get(c.kind, "All normal companies"))]
    return [(name, {c.id: group(c) for c in companies}) for name, group in levels]


def places(values):
    """{key: place from 0 to 100}; equal values share the middle of their places."""
    ordered = sorted(values.values())
    n = len(ordered)
    return {k: 100 * (bisect_left(ordered, v) + bisect_right(ordered, v) + 1) / 2 / n for k, v in values.items()}


def rank(companies, by_size=True, only_level=None):
    """{company: {ratio: Rank}} among valid values of the closest group that has enough of them."""
    ranks = {c.id: {} for c in companies}
    levels = _levels(companies, by_size)
    for kind, factors in RATIOS.items():
        ours = [c for c in companies if c.kind == kind]
        for factor, names in factors.items():
            skip_size = kind == "reit" or kind == "standard" and factor == "Profitability"
            use = [(l, g) for l, g in levels if not (skip_size and l == "industry and size") and only_level in (None, l)]
            for name in names:
                sign = -1 if name in LOWER_IS_BETTER else 1
                valid = {c.id: sign * c.ratios[name][0] for c in ours if name in c.ratios and c.ratios[name][1] == VALID}
                left = {c.id for c in ours}
                for level, group_of in use:
                    members, sizes = {}, {}
                    for c in ours:
                        group = group_of[c.id]
                        sizes[group] = sizes.get(group, 0) + 1
                        if c.id in valid:
                            members.setdefault(group, {})[c.id] = valid[c.id]
                    for group in sizes:
                        inside = members.get(group, {})
                        if len(inside) < ENOUGH_PEERS and level != "all" and not only_level:
                            continue
                        place = places(inside)
                        for id in [i for i in left if group_of[i] == group]:
                            ranks[id][name] = Rank(place.get(id), group, level, sizes[group], len(inside), level == use[0][0])
                            left.discard(id)
    return ranks


def _apply(company, names):
    return [n for n in names if company.ratios.get(n, (None, ""))[1] != NO_DEBT]


def factor_scores(companies, ranks, how=mean):
    """{company: {factor: average place, or None}}"""
    found = {}
    for c in companies:
        found[c.id] = {}
        for factor, names in RATIOS.get(c.kind, {}).items():
            apply = _apply(c, names)
            known = [ranks[c.id][n].place for n in apply if ranks[c.id][n].place is not None]
            found[c.id][factor] = how(known) if len(known) >= max(2, len(apply) / 2) else None
    return found


def score(factors, weights=FACTORS):
    """Weighted average; a missing factor can lower it but never raise it."""
    known = {f: factors.get(f) for f in weights if factors.get(f) is not None}
    if not known:
        return None
    plain = sum(weights[f] * v for f, v in known.items()) / sum(weights[f] for f in known)
    filled = sum(w * known.get(f, MIDDLE) for f, w in weights.items()) / sum(weights.values())
    return plain if len(known) == len(weights) else min(plain, filled)


def coverage(company, ranks, weights=FACTORS):
    """Percent of the ratios that apply and are valid, by factor weight."""
    total = 0
    for factor, names in RATIOS.get(company.kind, {}).items():
        apply = _apply(company, names)
        if factor in weights:
            total += weights[factor] * sum(ranks[company.id][n].place is not None for n in apply) / len(apply)
    return 100 * total / sum(weights.values())


def status(company, factors, covered, weights=FACTORS):
    if company.kind not in RATIOS:
        return NOT_RATED
    if any(factors[f] is None for f in CORE if f in weights) or covered < LEAST_COVERAGE:
        return NOT_ENOUGH
    if any(factors[f] is None for f in weights) or covered < FULL_COVERAGE or company.young:
        return PARTIAL
    if company.kind == "bank" and company.ratios.get("CET1 ratio", (None, ""))[1] != VALID:
        return LIMITED
    return SUFFICIENT


def letters(scores, companies, reference):
    """{company: (letter, place)}; the place is counted among the reference companies of the same kind."""
    found = {}
    for kind in RATIOS:
        ids = [c.id for c in companies if c.kind == kind and scores.get(c.id) is not None]
        ordered = sorted(scores[i] for i in ids if i in reference)
        for i in ids if ordered else ():
            place = bisect_right(ordered, scores[i]) / len(ordered)
            found[i] = (LETTERS[bisect_left(SHARES, place)], 100 * place)
    return found


@dataclass
class Ratings:
    companies: list
    ranks: dict
    factors: dict
    coverage: dict
    status: dict
    scores: dict
    reference: set
    letters: dict  # for every company with a score; only show those whose status allows it


def rate(companies, weights=FACTORS):
    ranks = rank(companies)
    factors = factor_scores(companies, ranks)
    covered = {c.id: coverage(c, ranks, weights) for c in companies if c.kind in RATIOS}
    states = {c.id: status(c, factors[c.id], covered.get(c.id, 0), weights) for c in companies}
    scores = {c.id: score(factors[c.id], weights) for c in companies if c.kind in RATIOS}
    reference = {i for i, s in states.items() if s in (SUFFICIENT, LIMITED)}
    return Ratings(companies, ranks, factors, covered, states, scores, reference, letters(scores, companies, reference))
