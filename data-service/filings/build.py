"""Reads every company and writes the datasets."""
import csv
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from multiprocessing import Pool
from pathlib import Path

from . import debt as debts
from . import sec
from .banks import LEVERAGE_ONLY, read_capital
from .companies import common_tickers, kind
from .facts import FORMS, MISSING, Fact, Figure, add
from .figures import BALANCES, FLOWS, QUARTERLY, Company
from .instance import add_missing
from .lenders import LENDERS, read_own_debt
from .market import split_factor
from .printed import add_printed_labels, capital_spending_labels, cash_line, cost_label, cost_not_printed, current_investments_line, depreciation_labels, interest_labels, leaves_out_wear, mislabelled, net_interest_label, printed_figures, provision_label, sales_label
from .restated import basis
from .ratios import Inputs, ratios
from .shares import diluted_by_class, in_listed_shares, on_one_scale, outstanding, per_listed
from .statements import read_statements

STALE = 205  # a newest period older than this many days means the company stopped reporting
LOOK_BACK = 400  # days in which filings missing from the bulk file are searched
WORKERS = 4
LONG_HISTORY, LONG_YEARS = ("sales", "operating_income", "pretax_income", "interest", "impairments"), 10


def scaled(figure, factor):
    if not figure or factor == 1:
        return figure
    note = f"{figure.note}; " if figure.note else ""
    return Figure(figure.value * factor, figure.status, [(sign * factor, fact) for sign, fact in figure.parts], f"{note}restated for share splits, times {factor:g}")


def _filing_for(filings, period_end, slack):
    """The report of a period; the SEC's own period date can be a few days off."""
    day = date.fromisoformat(period_end)
    for filing in filings:
        if filing[1] and abs((date.fromisoformat(filing[1]) - day).days) <= slack:
            return filing
    return None


def read_company(store, cik, as_of, market=None):
    """Everything known about one company on a day, or None when it has filed no figures."""
    since = (date.fromisoformat(as_of) - timedelta(days=LOOK_BACK)).isoformat()
    company_facts, added = add_missing(store, cik, store.company_facts(cik), as_of, since)
    company = Company(cik, company_facts, as_of)
    if not company.end:
        return None
    filing = _filing_for(store.filings(cik, as_of), company.period_end, store.period_slack)
    statements = read_statements(store, cik, filing[3]) if filing else {}
    cash_flow, income = (statements.get(name, ("", []))[1] for name in ("cash flow", "income statement"))
    spending, wear = capital_spending_labels(cash_flow), depreciation_labels(cash_flow)
    charges, net_charges = interest_labels(income), net_interest_label(income)
    provision = provision_label(income)
    total_sales, wrong = sales_label(income), mislabelled(income)
    printed_labels = spending[0] + spending[1] + wear + charges + [l for l in (provision, total_sales) if l]
    lacking = {l for l in printed_labels if not company.flow("sales", 0, [l])}  # no twelve months under this label
    if lacking:
        company = Company(cik, add_printed_labels(store, cik, company_facts, as_of, lacking), as_of)

    company.prints = printed_figures(statements)
    company.costs_without_wear = leaves_out_wear(income, FLOWS["cost_of_sales"][1])
    counted = outstanding(company, store, filing)  # before one class's own count can be taken for the company's
    whole_company = company.diluted_shares()
    if not whole_company:
        reports = store.filings(cik, as_of)
        diluted_by_class(store, company, reports[:1] + [r for r in reports[1:] if r[2] == "10-K"][:1])

    readers = {name: (lambda years, name=name: company.flow(name, years)) for name in FLOWS}
    readers.update({name: (lambda years, labels=labels: company.balance(labels, years)) for name, labels in BALANCES.items()})
    readers["capital_spending"] = lambda years: company.capital_spending(years, spending)
    readers["interest"] = lambda years: company.interest(years, charges, net_charges)
    readers["depreciation"] = lambda years: company.depreciation(years, wear)
    readers["net_income"], readers["whole_net_income"] = company.net_income, company.whole_net_income
    readers["sales"] = lambda years: company.sales(years, total_sales)
    for name in wrong:
        readers[name] = lambda years: MISSING
    costs, only_part = cost_label(income, FLOWS["cost_of_sales"][1])
    readers["cost_of_sales"] = lambda years: company.cost_of_sales(years, costs)
    company.costs_in_part = only_part or cost_not_printed(income, FLOWS["cost_of_sales"][1], company.facts, company.end)
    if company.costs_without_wear or company.costs_in_part:  # gross profit from it would look too good
        readers["cost_of_sales"] = lambda years: MISSING
    cash = cash_line(statements.get("balance sheet", ("", []))[1])
    if cash:
        # the bulk file sometimes misses the line that is printed; the page has it
        on_page = Figure(cash.value, "read", [(1, Fact(cash.label, "USD", None, company.end, cash.value, filing[2], filing[0], filing[3]))])
        readers["cash"] = lambda years: company.balance([cash.label], years) or (on_page if years == 0 else company.balance(BALANCES["cash"], years))
    sheet_lines = statements.get("balance sheet", ("", []))[1]
    short_term = readers["short_term_investments"]
    # some companies label money market funds this way that are already in cash
    if sheet_lines and short_term(0).value and not any(l.value and abs(l.value - short_term(0).value) < 1e-3 * abs(l.value) + 1 for l in sheet_lines):
        line = current_investments_line(sheet_lines)
        labels = [line.label] if line else []
        readers["short_term_investments"] = lambda years: company.balance(labels, years)
    readers["pretax_income"], readers["equity"], readers["goodwill"] = company.pretax, company.equity, company.goodwill
    if provision:
        readers["credit_provision"] = lambda years: company.flow("credit_provision", years, [provision]) or company.flow("credit_provision", years)
    submissions = store.submissions(cik) or {}
    submissions["sic"] = store.industry_code(cik, as_of) or submissions.get("sic")
    sort = kind(submissions["sic"], company)
    if sort == "bank" and company.prints.get("net_interest_income"):
        company.prints["sales"] = True  # they print the parts instead of a total
    if sort == "bank":  # a bank's sales are what it keeps after paying for its money
        def bank_sales(years):
            net, other = company.flow("net_interest_income", years), company.flow("noninterest_income", years)
            return add([net, other]) if net and other else company.flow("sales", years)
        readers["sales"] = bank_sales
        capital = read_capital(store, cik, submissions.get("name", ""), store.filings(cik, as_of, FORMS), company.end)
        company.reports_only_leverage = capital.note == LEVERAGE_ONLY
        readers["cet1_ratio"] = lambda years: capital if years == 0 else MISSING

    # a sum that holds a sold business in one piece and not in another is left empty; sales tell it best
    sales_basis = {}
    def on_one_basis(name, read, years):
        figure = read(years)
        if not figure:
            return figure
        if years not in sales_basis:
            sales_basis[years] = basis(company.facts, plain["sales"](years))
        own = basis(company.facts, figure)
        fits = own if own is None or sales_basis[years] is None else sales_basis[years]
        if fits is False:
            company.mixed.add((name, years))
            return MISSING
        return figure
    plain = {name: readers[name] for name in readers if name in FLOWS or name in ("capital_spending", "interest", "whole_net_income")}
    for name, read in plain.items():
        readers[name] = lambda years, name=name, read=read: on_one_basis(name, read, years)

    # debt is compared with the printed balance sheet for the newest period only
    if cik in LENDERS:
        found = read_own_debt(store, cik, filing) if filing else MISSING
        debt, status, printed = found, debts.CONFIRMED if found else debts.UNCERTAIN, None
    else:
        sheet = statements.get("balance sheet")
        printed = debts.read_debt(sheet[0], filing[3], sheet[1]) if sheet else None
        debt, status = debts.confirm(company.labelled_debt(), printed, company.balance(BALANCES["assets"]).value, readers["interest"](0).value, cik)
    company.debt_status = status
    readers["debt"] = lambda years: debt if years == 0 else company.labelled_debt(years)

    splits = (market or {}).get("splits", [])
    restate = lambda figure: scaled(figure, split_factor(splits, figure.parts[0][1].filed, as_of)) if figure else figure
    readers["diluted_shares"] = lambda years: on_one_scale(restate(company.diluted_shares(years)), restate(counted), cik)
    listed = per_listed(store.page(cik, filing[3], "R1.htm")) if filing else 1
    count = in_listed_shares(restate(counted), listed, whole_company)
    price = (market or {}).get("price")
    readers["shares"] = lambda years: count if years == 0 else MISSING
    readers["market_value"] = lambda years: Figure(count.value * price, "read", count.parts, "shares times price") if years == 0 and price and count else MISSING

    inputs = Inputs(company, readers)
    inputs.counts_direct_owners = bool(counted and whole_company and len(counted.parts) > 1 and counted.value > 1.25 * whole_company.value)
    inputs.owns_lender = cik in LENDERS
    found = ratios(inputs, sort)
    for name in readers:  # the newest year is kept also when no ratio of this kind of company needs it
        inputs.figure(name)
    if sort == "insurer":  # for the growth of its equity, see rating/groups.py
        inputs.figure("equity", 1)
    for name in LONG_HISTORY:  # to compare today's margin with the company's own past
        for years in range(LONG_YEARS):
            inputs.figure(name, years)
    quarters = {(name, back): company.quarter(name, back) for name in QUARTERLY for back in range(8)}
    return {
        "cik": cik, "kind": sort, "industry": submissions.get("sicDescription", ""), "sic": submissions["sic"] or "",
        "period_end": company.period_end, "filed": filing[0] if filing else "", "accession": filing[3] if filing else "",
        "reporting": (date.fromisoformat(as_of) - date.fromisoformat(company.period_end)).days <= STALE,
        "added": added, "statements": {k: v[0] for k, v in statements.items()},
        "debt_status": status, "labelled_debt": company.labelled_debt().value, "printed_debt": printed,
        "figures": inputs.kept, "quarters": quarters, "ratios": found,
        "first_day": date.fromordinal(company.facts.first_day()).isoformat(),
    }


def _one(job, store=None):
    cik, as_of, market = job
    store = store or _shared["store"]
    try:
        return cik, read_company(store, cik, as_of, market), ""
    except Exception as problem:  # one broken filing must not stop the others; it is listed in companies.csv
        return cik, None, f"{type(problem).__name__}: {problem}"


_shared = {}  # each process opens the bulk files once


def _start(store, workers):
    _shared["store"] = store
    sec.SPACING *= workers  # the limit is for all processes together


def _writer(folder, name, header):
    file = gzip.open(folder / name, "wt", newline="") if name.endswith(".gz") else open(folder / name, "w", newline="")
    writer = csv.writer(file)
    writer.writerow(header)
    return file, writer


def build(store, folder, as_of, only=None, workers=WORKERS):
    """Writes companies, figures, figure_facts, quarters, ratios and debt_check. Returns the number of companies per outcome."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    tickers = common_tickers(store.listed())
    saved = store.folder / "market.json"
    market = json.loads(saved.read_text()) if saved.exists() else {}
    chosen = [c for c, (ticker, _, _) in sorted(tickers.items()) if not only or ticker in only]
    jobs = [(c, as_of, market.get(tickers[c][0])) for c in chosen]
    names = {
        "companies.csv": "cik ticker name exchange outcome kind sic industry period_end filed accession filings_added_from_source balance_sheet_page income_statement_page cash_flow_page first_day problem",
        "figures.csv.gz": "cik ticker figure years_ago value status note",
        "figure_facts.csv.gz": "cik ticker figure years_ago times label unit period_start period_end value form filed accession",
        "quarters.csv.gz": "cik ticker figure quarters_ago value",
        "ratios.csv.gz": "cik ticker kind ratio value before_limits status uses",
        "debt_check.csv": "cik ticker status debt_used debt_from_labels debt_printed lines_add_up printed_lines page accession",
    }
    opened = {name: _writer(folder, name, header.split()) for name, header in names.items()}
    write = lambda name, row: opened[name][1].writerow(["" if v is None else v for v in row])
    counts = {}
    with Pool(workers, _start, (store, workers)) as pool:
        for cik, found, problem in pool.imap(_one, jobs, chunksize=8):
            ticker, exchange, name = tickers[cik]
            outcome = "failed" if problem else "no figures" if not found else "read" if found["reporting"] else "stopped reporting"
            counts[outcome] = counts.get(outcome, 0) + 1
            f = found or {}
            pages = f.get("statements", {})
            write("companies.csv", [cik, ticker, name, exchange, outcome, f.get("kind"), f.get("sic"), f.get("industry"), f.get("period_end"), f.get("filed"), f.get("accession"),
                                    " ".join(f.get("added", [])), pages.get("balance sheet"), pages.get("income statement"), pages.get("cash flow"), f.get("first_day"), problem])
            if outcome != "read":
                continue
            for (figure, years), v in sorted(f["figures"].items()):
                write("figures.csv.gz", [cik, ticker, figure, years, v.value, v.status, v.note])
                for times, fact in v.parts:
                    label, unit, start, end, value, form, filed, accession = fact
                    write("figure_facts.csv.gz", [cik, ticker, figure, years, times, label, unit, date.fromordinal(start) if start else "", date.fromordinal(end), value, form, filed, accession])
            for (figure, back), v in f["quarters"].items():
                if v:
                    write("quarters.csv.gz", [cik, ticker, figure, back, v.value])
            for r in f["ratios"]:
                write("ratios.csv.gz", [cik, ticker, f["kind"], r.name, r.value, r.raw, r.status, " ".join(f"{n}[{y}]" for n, y in r.uses)])
            p, used = f["printed_debt"], f["figures"].get(("debt", 0), MISSING)
            write("debt_check.csv", [cik, ticker, f["debt_status"], used.value, f["labelled_debt"], p and p.debt, p and p.adds_up, p and p.text, p and p.page, p.accession if p else f["accession"]])
    for file, _ in opened.values():
        file.close()
    return counts


def download_pages(store, as_of, only=None):
    """Fetches the pages `build` needs in one process, which is the fastest the SEC allows."""
    tickers = common_tickers(store.listed())
    chosen = [c for c, (ticker, _, _) in tickers.items() if not only or ticker in only]
    with ThreadPoolExecutor(8) as pool:
        return sum(pool.map(lambda c: bool(_one((c, as_of, None), store)[1]), chosen))
