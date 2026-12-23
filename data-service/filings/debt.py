"""Debt, compared with the balance sheet the company printed.

Labels alone are not enough: companies leave out pieces, and a missing label does not mean no debt.
So every liability line on the printed balance sheet is read. Only when the lines add up to total
liabilities is the page trusted, either to confirm the labels, to replace them, or to say there is no debt.
"""
import re
from dataclasses import dataclass, field

from .facts import MISSING, Figure

CONFIRMED = "DEBT_CONFIRMED"  # printed debt lines agree with the labels, or come from a page that adds up
NO_DEBT = "ZERO_DEBT_CONFIRMED"  # every liability line was read, they add up, none is debt
UNCERTAIN = "DEBT_DEFINITION_UNCERTAIN"  # labels and page give different amounts
NOT_COMPARED = "DEBT_NOT_COMPARED"  # labels only; the page could not be used
FAILED = "DEBT_EXTRACTION_FAILED"  # signs of debt but no amount: debt stays unknown
NOT_REPORTED = "DEBT_NOT_REPORTED"  # nothing found and nothing confirmed: debt stays unknown

ADDS_UP = 0.01  # lines may miss total liabilities by this share
AGREES, AGREES_OF_ASSETS = 0.10, 0.005  # page and labels agree within either
INTEREST_WITHOUT_DEBT = 0.004  # interest above this share of assets contradicts "no debt"

DEBT_TEXT = re.compile(
    r"\b(debt|borrowings?|borrowed funds|notes?( and (loans?|bonds?))?,? payable|loans?|lines? of credit|credit facilit(?:y|ies)|credit agreement|convertible (senior )?notes"
    r"|vendor financing|senior notes|term loan|mortgage|bonds|commercial paper|financ(ing|e) obligation|revolv|revolver|debentures|promissory note|notes|long-term obligations?)\b",
    re.I,
)
NOT_DEBT_TEXT = re.compile(r"see (accompanying )?notes|trade notes|accounts (and notes )?payable|consideration|contingenc|commitments|operating lease", re.I)
DEBT_LABEL = re.compile(
    r"Debt|Borrowing|LoansPayable|LinesOfCredit|LineOfCredit|NotesPayable|ConvertibleNotes|SeniorNotes|CommercialPaper|FinanceObligation|FinancingObligation|SecuredLongTerm|NotesAndLoans",
    re.I,
)
NEVER_LABEL = re.compile(r"OtherThanLongtermDebt|Consideration|InvestmentContract|DebtSecurities|AvailableForSale")
NEVER_TEXT = re.compile(
    r"benefits|investment contract|accrued interest|other long-term (obligation|liab)|supplier|pension|retirement|other accrued|other current(?! debt)|fuel card|performance bonds|escrow|securities (lending|loan)"
    r"|floor ?plan",  # dealers finance the cars they sell this way; not counted as debt
    re.I,
)
# Found by reading the notes: the balance sheet does not call these debt, so "no debt" would be wrong.
DEBT_IN_NOTES = {771266: "Kopin: loan described in the notes", 1022408: "ePlus: inventory financing shown as payables"}
EQUITY_HEADING = re.compile(r"(stockholders|shareholders|members|partners|shareowners)['’]?\s*['’]?\s*(equity|deficit|capital|\()", re.I)
EQUITY_START = re.compile(r"(total )?(stockholders|shareholders|shareowners)['’]? ?equity|(common|preferred|class a|additional paid|capital stock)", re.I)


@dataclass
class PrintedDebt:
    page: str
    accession: str
    assets: float = None
    adds_up: bool = None  # None: no total to compare with
    debt: float = 0.0
    lines: list = field(default_factory=list)  # (text, value) of the debt lines
    vague: float = 0.0  # part of debt that is only called "long-term obligations"
    items: int = 0

    @property
    def text(self):
        return " + ".join(t for t, _ in self.lines)


def _is_debt(line):
    text = re.sub(r"\(.*?\)|(see |, )?notes? \d+.*", "", line.text, flags=re.I)
    if not (DEBT_TEXT.search(text) and not NOT_DEBT_TEXT.search(line.text) or DEBT_LABEL.search(line.label)):
        return False
    if re.search(r"\blease", line.text, re.I) or "Lease" in line.label:  # a lease line counts only when it also names debt
        if not DEBT_TEXT.search(re.sub(r"(finance|financing|capital) (lease )?obligations?", "", line.text)):
            return False
    return not NEVER_LABEL.search(line.label) and not NEVER_TEXT.search(line.text)


def _is_vague(line):
    """'Long-term obligations' can be debt, pensions or licences."""
    return not DEBT_TEXT.search(re.sub(r"long-term obligations?", "", line.text, flags=re.I)) and not DEBT_LABEL.search(line.label)


def _liabilities(lines):
    """(lines up to the equity part, total liabilities, how many lines come before that total)"""
    found, total, before_total = [], None, None
    for line in lines:
        if line.label == "StockholdersEquityAbstract" or line.value is None and EQUITY_HEADING.match(line.text) or EQUITY_START.match(line.text):
            break
        if line.tag.endswith("gaap_Liabilities") or re.match(r"total\s+liabilities$", line.text, re.I):
            total, before_total = line.value, len(found)
        elif line.value is not None:
            found.append(line)
    return found, total, before_total


def _without_subtotals(lines):
    """Drops a line that starts with "total" or "net" and repeats the sum of the lines right above it."""
    kept = []
    for line in lines:
        if re.match(r"(sub)?total|net\b", line.text, re.I) or re.search(r"\btotal\b|\bnet$", line.text, re.I):
            added = 0
            for count, above in enumerate(reversed(kept), 1):
                added += above.value
                if count > 1 and line.value and abs(added / line.value - 1) < 0.0005:
                    break
            else:
                kept.append(line)
        else:
            kept.append(line)
    return kept


def read_debt(page, accession, lines):
    """What a printed balance sheet says about debt, or None when it has no total assets."""
    start = next((i for i, l in enumerate(lines) if l.value and (l.tag.endswith("gaap_Assets") or re.match(r"total\s+assets", l.text, re.I))), None)
    if start is None:
        return None
    assets = lines[start].value
    equity = [
        l.value for l in lines
        if l.value is not None and (l.label == "StockholdersEquity" or l.label.startswith("StockholdersEquity") and l.label.endswith("NoncontrollingInterest")
                                    or re.match(r"total\s+(stockholders|shareholders|shareowners)", l.text, re.I))
    ]
    liabilities, total, before_total = _liabilities(lines[start + 1:])
    if not liabilities:  # utilities print equity first, then debt, then the other liabilities
        ends = [i for i, l in enumerate(lines) if l.value is not None and l.label.startswith("StockholdersEquity")]
        close = next((i for i, l in enumerate(lines) if l.label == "LiabilitiesAndStockholdersEquity"), len(lines))
        if ends and ends[-1] < close:
            liabilities, total, before_total = _liabilities(lines[ends[-1] + 1:close])
            liabilities = [l for l in liabilities if not re.match(r"total\s+capitalization", l.text, re.I)]
            before_total = None if total is None else before_total
    # some companies print the lines of a related entity below the last total
    last = next((i for i, l in enumerate(lines) if l.label == "LiabilitiesAndStockholdersEquity"), None)
    below = [] if last is None else [
        l for l in lines[last + 1:] if l.value and re.search(r"Payable|Accrued|Debt|Loan|Note|Liabilit", l.tag) and not re.search(r"Receiv|Asset", l.tag)
    ]
    subtotal = lambda l: (
        l.label in ("LiabilitiesCurrent", "LiabilitiesNoncurrent")
        or re.match(r"total\s+(current|non-?current|long-?term|other)\s+liab", l.text, re.I)
    )
    items = [l for l in liabilities if not subtotal(l)]
    counted = [l for l in liabilities[:before_total] if not subtotal(l)]

    def complete(lines):
        added = sum(l.value for l in lines)
        if total:
            return abs(added / total - 1) < ADDS_UP
        return any(abs(added - (assets - e)) < 0.005 * assets for e in equity) if equity else None

    adds_up = complete(counted)
    if adds_up is not True and below and complete(counted + below):
        adds_up, items = True, items + below
    if adds_up is not True:
        fewer = _without_subtotals(counted)
        if len(fewer) < len(counted) and complete(fewer):
            adds_up, items = True, fewer
    debt = [l for l in items if _is_debt(l)]
    return PrintedDebt(
        page, accession, assets, adds_up, sum(l.value for l in debt), [(l.text, l.value) for l in debt],
        sum(l.value for l in debt if _is_vague(l)), len(items),
    )


def confirm(labelled, printed, assets, interest, cik=None):
    """(Figure, status). The figure is empty whenever debt is not known."""
    known = labelled.value
    same_day = bool(printed and printed.assets and assets and abs(printed.assets / assets - 1) < 0.01)
    adds_up = same_day and printed.adds_up is True
    shown = printed.debt if same_day else None
    agree = lambda a, b: abs(a - b) <= AGREES * a or abs(a - b) <= AGREES_OF_ASSETS * (assets or 0)
    if shown is not None and printed.vague and not (known and abs(known - shown) <= AGREES * known):
        shown -= printed.vague
    from_page = lambda: Figure(shown, "read", [], f"printed balance sheet {printed.accession}/{printed.page}: {printed.text or 'no debt line'}")
    costs = interest or 0

    if known:  # the labels show debt
        if shown and adds_up and shown > 0.5 * known:
            return from_page(), CONFIRMED
        if not shown:
            return labelled, NOT_COMPARED
        return labelled, CONFIRMED if agree(known, shown) else UNCERTAIN
    if adds_up and shown:
        return from_page(), CONFIRMED
    if adds_up:
        if cik in DEBT_IN_NOTES:
            return MISSING, UNCERTAIN
        # interest without debt means something was missed, unless a debt line is printed at zero (repaid in the year)
        if costs > INTEREST_WITHOUT_DEBT * assets and not printed.lines:
            return MISSING, FAILED
        return from_page(), NO_DEBT
    if shown or costs > 0.0015 * (assets or float("inf")):
        return MISSING, FAILED
    return MISSING, NOT_REPORTED
