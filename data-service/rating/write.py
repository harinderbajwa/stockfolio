"""Rates every company and writes the results."""
import csv
import gzip
import json
from pathlib import Path

from . import diagnostics as d
from .groups import groups
from .load import load
from .model import FACTORS, LETTERS, LIMITED, NO_DEBT, PARTIAL, RATIOS, VERSION, WITH_LETTER, registry
from .scoring import VALID, letters, rate

BAD_DEBT = ("DEBT_NOT_REPORTED", "DEBT_EXTRACTION_FAILED", "DEBT_DEFINITION_UNCERTAIN")


def _write(folder, name, rows):
    path = folder / name
    with (gzip.open(path, "wt", newline="") if name.endswith(".gz") else open(path, "w", newline="")) as file:
        writer = csv.DictWriter(file, list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def _round(value, digits=1):
    return "" if value is None else round(value, digits)


def _range(c, rated):
    """Letters the company could get, whatever its missing factors would have been."""
    factors = rated.factors[c.id]
    ends = []
    for guess in (0, 100):
        value = sum(w * (guess if factors[f] is None else factors[f]) for f, w in FACTORS.items()) / sum(FACTORS.values())
        ends.append(letters({**{i: rated.scores[i] for i in rated.reference}, c.id: value}, rated.companies, rated.reference)[c.id][0])
    return " to ".join(ends)


def _warnings(c, profit, cheap, flag, trend, steady, shown):
    statuses = [s for _, s in c.ratios.values()]
    tests = {
        "PROFIT_FAR_ABOVE_PAST": profit == "Far above its past", "NEWLY_PROFITABLE": profit == "Newly profitable", "ONE_QUARTER_DOMINATES": profit == "Rests on one quarter",
        "SHORT_HISTORY": c.young, "CHEAP_ONLY_ON_TODAYS_MARGIN": cheap == "Cheap only on today's margin", "CHEAP_ONLY_IF_SALES_LAST": cheap == "Cheap only if today's sales last",
        "BALANCE_SHEET_HIGH": flag == "High", "MARGINS_FALLING_FASTER": trend == "Margins falling faster",
        "BANK_STRENGTH_LIMITED": c.kind == "bank" and c.ratios["CET1 ratio"][1] != VALID, "VALUE_HELD_FOR_CHECKING": "held for checking" in statuses,
        "FIGURES_NOT_EXTRACTED": statuses.count("not extracted") >= 3, "LETTER_FRAGILE": shown and steady == "Fragile",
        c.more["debt_status"]: c.more["debt_status"] in BAD_DEBT and c.kind in ("standard", "reit"),
    }
    return " ".join(name for name, true in tests.items() if true)


def write(source, folder, as_of, before=None):
    """Returns the number of companies per status. `before` is an older folder of datasets, for the change in letter."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    rated = rate(load(source))
    cheap, ways = d.valuations(rated.companies), d.scenarios(rated)
    earlier = load(before) if before else None
    old = rate(earlier) if before else None
    companies, rankings, factors, internal, sensitivity = [], [], [], [], []
    for c in rated.companies:
        row, state = c.more["row"], rated.status[c.id]
        shown = state in WITH_LETTER
        letter, place = rated.letters.get(c.id, ("", None))
        normal = c.kind == "standard"
        profit, (flag, reasons), trend = (d.profit(c), d.balance_sheet(c), d.trend(c)) if normal else ("", ("", []), "")
        worth = d.cheapness(*cheap[c.id]) if normal else ""
        steady, low, high = d.steadiness(c.id, ways) if shown else ("", None, None)
        then = old.status.get(c.id) if old else None
        # a bank rated without its capital ratio then and with it now can't be compared with itself
        previous = old.letters[c.id][0] if then in WITH_LETTER and (then == LIMITED) == (state == LIMITED) else ""
        level = next((r for r in rated.ranks[c.id].values()), None)
        companies.append({
            "cik": c.id, "ticker": c.ticker, "name": row["name"], "kind": c.kind, "rating_as_of": as_of, "period_end": c.period_end, "filed": row["filed"], "model_version": VERSION,
            "industry": c.industry, "compared_with": level.group if level else "", "companies_compared": level.valid if level else "",
            **{f.lower(): _round(rated.factors[c.id].get(f), 0) for f in FACTORS},
            "score": _round(rated.scores[c.id]) if shown else "", "place": _round(place, 0) if shown else "", "letter": letter if shown else "", "status": state,
            "letter_range": _range(c, rated) if state == PARTIAL else "", "coverage": _round(rated.coverage.get(c.id), 0),
            "missing_factors": " ".join(f for f, v in rated.factors[c.id].items() if v is None), "previous_letter": previous,
            "letters_up": LETTERS.index(letter) - LETTERS.index(previous) if shown and previous else "",
            "profit_check": profit, "balance_sheet_check": flag, "balance_sheet_reasons": "; ".join(reasons), "valuation_check": worth, "margin_trend": trend,
            "steadiness": steady, "letters_other_methods": f"{low} to {high}" if low else "", "letter_on_normal_margins": ways["normal margins"].get(c.id, ("", ""))[1] if shown and normal else "",
            "warnings": _warnings(c, profit, worth, flag, trend, steady, shown),
        })
        internal.append({"cik": c.id, "ticker": c.ticker, "status": state, "score": _round(rated.scores.get(c.id)), "place": _round(place), "note": "for debugging only, not a rating"})
        for factor, names in RATIOS.get(c.kind, {}).items():
            apply = [n for n in names if c.ratios[n][1] != NO_DEBT]
            valid = sum(c.ratios[n][1] == VALID for n in apply)
            factors.append({"cik": c.id, "ticker": c.ticker, "factor": factor, "score": _round(rated.factors[c.id][factor]), "valid_ratios": valid, "ratios_that_apply": len(apply), "ratios": len(names),
                            "limited": factor == "Strength" and c.kind == "bank" and c.ratios["CET1 ratio"][1] != VALID, "model_version": VERSION})
            for n in names:
                r, (value, why) = rated.ranks[c.id][n], c.ratios[n]
                rankings.append({"cik": c.id, "ticker": c.ticker, "factor": factor, "ratio": n, "value": value, "status": why, "place": _round(r.place), "compared_with": r.group,
                                 "level": r.level, "group_size": r.size, "valid_values": r.valid, "closest_group": r.first_choice, "model_version": VERSION})
        if shown:
            sensitivity += [{"cik": c.id, "ticker": c.ticker, "method": name, "score": _round(w[c.id][0], 2), "place": _round(w[c.id][2]), "letter": w[c.id][1], "model_version": VERSION} for name, w in ways.items() if c.id in w]
    for name, rows in (("company_ratings.csv", companies), ("factor_scores.csv", factors), ("metric_rankings.csv.gz", rankings), ("sensitivity_scenarios.csv.gz", sensitivity), ("internal_scores.csv", internal)):
        _write(folder, name, rows)
    if before:  # banks, insurers and trusts get a group instead of a letter, from two years together
        found = groups(rated.companies, earlier)
        (folder / "groups.json").write_text(json.dumps({id: {"group": g, "parts": {n: None if p is None else round(p) for n, p in parts.items()}} for id, (g, parts) in found.items()}))
    (folder / "model_registry.json").write_text(json.dumps(registry(), indent=1))
    counts = {}
    for state in rated.status.values():
        counts[state] = counts.get(state, 0) + 1
    return counts
