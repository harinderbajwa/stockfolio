"""Reads the data service's datasets."""
import csv
import gzip
from pathlib import Path

from .model import ASSETS_WITHOUT_MARKET_VALUE, SMALLEST_MARKET_VALUE
from .scoring import Company


def _rows(folder, name):
    path = Path(folder) / name
    with (gzip.open(path, "rt", newline="") if name.endswith(".gz") else open(path, newline="")) as file:
        yield from csv.DictReader(file)


def _number(text):
    return float(text) if text else None


def load(folder):
    """The companies to rate. `more` keeps the figures, quarters and the company's row for the diagnostics."""
    listed = {r["cik"]: r for r in _rows(folder, "companies.csv") if r["outcome"] == "read"}
    figures, quarters, ratios, debt = ({k: {} for k in listed} for _ in range(4))
    direct = set()  # their market value counts owners who hold their part directly in the business, see ratios.py
    for r in _rows(folder, "figures.csv.gz"):
        if r["cik"] in listed:
            figures[r["cik"]][(r["figure"], int(r["years_ago"]))] = _number(r["value"])
    for r in _rows(folder, "quarters.csv.gz"):
        if r["cik"] in listed:
            quarters[r["cik"]][(r["figure"], int(r["quarters_ago"]))] = _number(r["value"])
    for r in _rows(folder, "ratios.csv.gz"):
        if r["cik"] in listed:
            ratios[r["cik"]][r["ratio"]] = (_number(r["value"]), r["status"])
            if "whole_net_income[0]" in r["uses"]:
                direct.add(r["cik"])
    for r in _rows(folder, "debt_check.csv"):
        if r["cik"] in listed:
            debt[r["cik"]] = r["status"]
    found = []
    for cik, r in listed.items():
        worth, assets = figures[cik].get(("market_value", 0)), figures[cik].get(("assets", 0))
        if not assets or (worth < SMALLEST_MARKET_VALUE if worth is not None else assets < ASSETS_WITHOUT_MARKET_VALUE):
            continue
        more = {"figures": figures[cik], "quarters": quarters[cik], "row": r, "debt_status": debt[cik], "direct_owners": cik in direct}
        found.append(Company(int(cik), r["ticker"], r["kind"], int(r["sic"] or 0), assets, ratios[cik], r["first_day"], r["period_end"], more))
    return found
