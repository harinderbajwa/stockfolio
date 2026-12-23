"""The financial statements as a filing prints them.

The SEC shows every statement as a small page (R2.htm, R3.htm and so on). Unlike the bulk file,
a page says which lines the company chose to print, in which order, and what they add up to.
"""
import html
import re
from dataclasses import dataclass
from typing import Optional

FIRST_PAGE, LAST_PAGE = 2, 10


@dataclass
class Line:
    text: str
    tag: str  # for example us-gaap_LongTermDebtNoncurrent; companies also invent their own
    value: Optional[float]  # newest column

    @property
    def label(self):
        return self.tag.split("_")[-1]

    @property
    def standard(self):
        return self.tag.startswith("us-gaap_")


def _plain(markup):
    return html.unescape(re.sub(r"<[^>]+>", "", markup)).replace("\xa0", " ").strip()


def _number(markup):
    text = _plain(markup).replace("$", "").replace(",", "").strip()
    found = re.match(r"\(?\s*(\d+(?:\.\d+)?|\.\d+)", text)
    if not found:
        return None
    return -float(found[1]) if text.startswith("(") else float(found[1])


def read_page(page):
    """(title, lines) of one page. Amounts are in dollars."""
    page = page.split('<div style="display: none;">')[0]
    title = _plain(re.search(r'<th class="tl".*?</th>', page, re.S)[0]) if '<th class="tl"' in page else ""
    scale = re.search(r"\$ in (Thousands|Millions|Billions)", title, re.I)
    factor = {"thousands": 1e3, "millions": 1e6, "billions": 1e9}[scale[1].lower()] if scale else 1
    rows = []
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", page, re.S):
        # footnote marks sit in their own narrow cells
        cells = [body for kind, body in re.findall(r"<td([^>]*)>(.*?)</td>", row, re.S) if not re.search(r'class="(fn|th)"', kind)]
        if len(cells) < 2:
            continue
        tag = re.search(r"defref_([\w-]+)", row)
        rows.append((_plain(cells[0]), tag[1] if tag else "", [_number(c) for c in cells[1:]]))
    # some pages start with a column for the quarter that is left almost empty
    width = max((len(numbers) for *_, numbers in rows), default=0)
    filled = [sum(len(numbers) > i and numbers[i] is not None for *_, numbers in rows) for i in range(width)]
    newest = next((i for i, n in enumerate(filled) if n >= 0.5 * max(filled)), 0)
    values = [numbers[newest] if len(numbers) > newest else None for *_, numbers in rows]
    return title, [Line(text, tag, None if value is None else value * factor) for (text, tag, _), value in zip(rows, values)]


def kind_of(lines):
    labels = {line.label for line in lines}
    if any(l.startswith("NetCashProvidedByUsedIn") and "OperatingActivities" in l for l in labels):
        return "cash flow"
    if any(line.value and (line.label == "Assets" or re.match(r"total\s+assets", line.text, re.I)) for line in lines) and any("iabilit" in line.text for line in lines):
        return "balance sheet"
    profit = {"NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "IncomeLossFromContinuingOperations"}
    above = {"IncomeTaxExpenseBenefit", "EarningsPerShareBasic", "EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "OperatingIncomeLoss"}
    # the statement of changes in equity shows net income too, next to shares issued
    if labels & profit and labels & above and not any("StockIssued" in l for l in labels):
        return "income statement"
    return None


def read_statements(store, cik, accession, wanted=("balance sheet", "income statement", "cash flow")):
    """{kind: (page name, lines)}; stops as soon as everything wanted is found."""
    found = store.saved_statements(cik, accession)
    if found is not None:
        return found
    found = {}
    for number in range(FIRST_PAGE, LAST_PAGE + 1):
        name = f"R{number}.htm"
        page = store.page(cik, accession, name)
        if page is None:
            break
        _, lines = read_page(page)
        kind = kind_of(lines)
        if kind in wanted and kind not in found:
            found[kind] = (name, lines)
            if len(found) == len(wanted):
                break
    return found
