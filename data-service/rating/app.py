"""Writes the small file that the website reads. Only normal companies carry a letter there: the tests of banks and REITs did not all pass.

    python3 -m rating.app --ratings ratings --store store --out ../data/company-rating/ratings.json

The file is in a public repository, so it holds no prices. Ratios that use one give only their place."""
import argparse
import csv
import gzip
import json
from pathlib import Path

from .model import PARTIAL, RATIOS
from .scoring import VALID

SHOWN = "standard"
FACTORS = tuple(RATIOS[SHOWN])
WITH_PRICE = RATIOS[SHOWN]["Valuation"]
WARNINGS = {
    "PROFIT_FAR_ABOVE_PAST", "NEWLY_PROFITABLE", "ONE_QUARTER_DOMINATES", "CHEAP_ONLY_ON_TODAYS_MARGIN", "CHEAP_ONLY_IF_SALES_LAST",
    "MARGINS_FALLING_FASTER", "SHORT_HISTORY", "LETTER_FRAGILE",
}


def _rows(path):
    with (gzip.open(path, "rt", newline="") if path.name.endswith(".gz") else open(path, newline="")) as file:
        yield from csv.DictReader(file)


def _whole(text):
    return round(float(text)) if text else None


def pack(ratings, rankings, tickers):
    """`tickers` lists every ticker of a company, by its SEC number."""
    groups, companies, symbols = {}, {}, {}
    ratios = {}
    for r in rankings:
        if r["status"] != VALID:
            found = [None, None, None, None, r["status"]]
        else:
            value = None if r["ratio"] in WITH_PRICE else float(f"{float(r['value']):.4g}")
            found = [_whole(r["place"]), value, groups.setdefault(r["compared_with"], len(groups)), int(r["valid_values"])]
        ratios.setdefault(r["cik"], {})[r["ratio"]] = found
    for r in ratings:
        for symbol in {r["ticker"], *tickers.get(int(r["cik"]), ())}:
            symbols[symbol] = r["cik"]
        found = companies[r["cik"]] = {"kind": r["kind"], "filed": r["filed"], "end": r["period_end"]}
        if r["kind"] != SHOWN:
            continue
        if not r["letter"]:
            found["missing"] = r["missing_factors"].split()
            continue
        found |= {
            "letter": r["letter"], "place": _whole(r["place"]), "score": float(r["score"]), "coverage": _whole(r["coverage"]), "industry": r["industry"],
            "factors": [_whole(r[f.lower()]) for f in FACTORS], "ratios": [ratios[r["cik"]][n] for f in FACTORS for n in RATIOS[SHOWN][f]],
            "warnings": [w for w in r["warnings"].split() if w in WARNINGS], "other_methods": r["letters_other_methods"].split(" to "),
        }
        optional = {
            "range": r["letter_range"].split(" to ") if r["status"] == PARTIAL else None, "before": r["previous_letter"],
            "normal_margins": r["letter_on_normal_margins"], "balance_sheet": [r["balance_sheet_check"], *r["balance_sheet_reasons"].split("; ")] if r["balance_sheet_reasons"] else None,
        }
        found |= {k: v for k, v in optional.items() if v}
    return {"factors": {f: RATIOS[SHOWN][f] for f in FACTORS}, "groups": list(groups), "symbols": symbols, "companies": companies}


def website_file(ratings, store, out):
    """Returns how many companies have a letter."""
    rows = list(_rows(ratings / "company_ratings.csv"))
    tickers = {}
    for cik, _, ticker, _ in json.loads((store / "company_tickers_exchange.json").read_text())["data"]:
        tickers.setdefault(cik, []).append(ticker)
    head = {"as_of": rows[0]["rating_as_of"], "model": rows[0]["model_version"]}
    out.parent.mkdir(parents=True, exist_ok=True)
    found = pack(rows, _rows(ratings / "metric_rankings.csv.gz"), tickers)
    out.write_text(json.dumps({**head, **found}, separators=(",", ":")))
    return sum("letter" in c for c in found["companies"].values())


def main():
    parser = argparse.ArgumentParser(prog="rating.app", description=__doc__)
    parser.add_argument("--ratings", type=Path, default=Path("ratings"))
    parser.add_argument("--store", type=Path, default=Path("store"))
    parser.add_argument("--out", type=Path, default=Path("../data/company-rating/ratings.json"))
    options = parser.parse_args()
    print(website_file(options.ratings, options.store, options.out), "letters")


if __name__ == "__main__":
    main()
