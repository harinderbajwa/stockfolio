"""The lines a company prints decide which labels its figures are read from.

Companies choose between dozens of labels, and some invent their own. The bulk file leaves invented
labels out, so those amounts are read from the filing itself.
"""
import re

from .facts import FORMS
from .instance import read_instance, whole_company

PROPERTY = {
    "PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets", "PaymentsToAcquireOtherPropertyPlantAndEquipment",
    "PaymentsToAcquireOtherProductiveAssets", "PaymentsForCapitalImprovements", "PaymentsToAcquireMachineryAndEquipment", "PaymentsToAcquireBuildings",
    "PaymentsToAcquireFurnitureAndFixtures", "PaymentsForConstructionInProcess", "PaymentsToAcquireOilAndGasPropertyAndEquipment",
    "PaymentsToAcquireOilAndGasProperty", "PaymentsToExploreAndDevelopOilAndGasProperties", "PaymentsToAcquireMiningAssets",
    "PaymentsForTenantImprovements", "PaymentsToAcquireLandHeldForUse", "PaymentsToDevelopRealEstateAssets", "PaymentsForProceedsFromProductiveAssets", "PaymentsToAcquireEquipmentOnLease",
}
SOFTWARE = {"PaymentsToDevelopSoftware", "PaymentsForSoftware", "PaymentsToAcquireSoftware"}
OWN_SPENDING = re.compile(
    r"capital expenditures?\b|(purchases?|additions?|acquisitions?|payments?|investments?|expenditures?|costs?)\b.*\b(propert(y|ies),? (plant )?(and|&|,) |premises|equipment|fixed assets|software)"
    r"|\b(property|equipment|premises|software)\b.*\b(purchases|additions|expenditures)|^capitali[sz](ed|ation of) (internal(ly)?[- ](use|developed) )?(software|technology)|^expenditures for facility",
    re.I,
)
NOT_SPENDING = re.compile(r"proceeds|sales? of|dispos|unpaid|accrued|included in|business(es)?\b|equity|insurance|grant|reimburs|deposit|receivable|other real estate|natural dis", re.I)

INTEREST = {
    "InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestAndDebtExpense", "InterestExpenseOperating",
    "InterestExpenseBorrowings", "InterestExpenseLongTermDebt",
}
OWN_INTEREST = re.compile(r"^(net )?interest (and (other )?(financ\w+|debt)( related)? |and other |and amortization of [\w ]+)?(expenses?|charges?|costs?)\b", re.I)
NOT_INTEREST = re.compile(r"income|percent|excluding interest|before interest|deposits|%", re.I)


def _own(line):
    return bool(line.tag) and not re.match(r"(us-gaap|srt|dei|ifrs-full|ecd)_", line.tag)


def capital_spending_labels(cash_flow):
    """(property labels, software labels) of the printed cash-flow statement; invented labels start with 'own:'."""
    marks = [i for i, l in enumerate(cash_flow) if "InvestingActivities" in l.label]
    if not marks:
        return [], []
    section = cash_flow[marks[0]:marks[-1] + 1] if len(marks) > 1 else cash_flow[max(0, marks[0] - 20):marks[0]]
    heading = [i for i, l in enumerate(section) if "OperatingActivities" in l.label]
    section = section[heading[-1] + 1:] if heading else section
    main, software = [], []
    for line in section:
        if line.value is None:
            continue
        if line.standard:
            other = line.label in ("PaymentsToAcquireOtherProductiveAssets", "PaymentsToAcquireBuildings") and not OWN_SPENDING.search(line.text)  # often patents, or whole businesses
            target = None if other else main if line.label in PROPERTY else software if line.label in SOFTWARE else None
            name = line.label
        else:
            fits = _own(line) and line.value <= 0 and OWN_SPENDING.search(line.text) and not NOT_SPENDING.search(line.text)
            target = (software if re.search("software", line.text, re.I) and not re.search("propert|equipment", line.text, re.I) else main) if fits else None
            name = "own:" + line.label
        if target is not None and name not in target:
            target.append(name)
    return main, software


def interest_labels(income_statement):
    """Labels of the printed interest expense; empty when only a net amount, or nothing, is printed."""
    found = {}
    for line in income_statement:
        if line.value is None or "deposit" in line.text.lower():
            continue
        if line.standard and (line.label in INTEREST or "InterestExpense" in line.label and re.fullmatch("interest expense", line.text.strip(), re.I)):
            found.setdefault(line.label, line.text)
        elif _own(line) and OWN_INTEREST.search(line.text) and not NOT_INTEREST.search(line.text) and "IncomeExpense" not in line.label:
            found.setdefault("own:" + line.label, line.text)
    # a printed total beats its parts
    total = [l for l, text in found.items() if re.match("total", text, re.I)] or [l for l in found if l in ("InterestExpense", "InterestAndDebtExpense")]
    return total[:1] or list(found)


NET_INTEREST = {"InterestIncomeExpenseNonoperatingNet", "InterestIncomeExpenseNet"}


def net_interest_label(income_statement):
    """The label of a line like 'Interest expense, net', which already has interest income taken off."""
    for line in income_statement:
        if line.value is not None and line.label in NET_INTEREST and line.standard and re.match(r"(net )?interest expense", line.text, re.I):
            return line.label
    return None


AMORTIZATION = re.compile(r"^(other )?amortization( expense| and impairments?)?( of (\w+[ -]){0,3}(intangible|software|purchased|acquired|other assets).*)?( expense)?$|^(\w+ )?intangibles?( assets?)? amortization", re.I)
NOT_AMORTIZATION = re.compile(r"financ|debt|lease|contract|compensation|discount|premium|content|program|cloud|deferred|inventor|liabilit|to income|\bmarket\b|^amortization, net", re.I)


# goods rented out until sold, video games and rent under another name: costs of doing business, not wear
NOT_WEAR = re.compile("merchandise|^amortization.*software development costs|of right-of-use|on operating leases", re.I)


def depreciation_labels(cash_flow):
    """Depreciation, plus the amortization of intangible assets and the depreciation inside cost of sales
    when the company prints them on lines of their own."""
    base, extra, inside = "", [], []
    for line in cash_flow:
        if line.value is None:
            continue
        if "InvestingActivities" in line.label:
            break
        if NOT_WEAR.search(line.text):
            continue
        name = line.label if line.standard else "own:" + line.label if _own(line) else ""
        text = re.sub(r"\s*\([^)]*note[^)]*\)|,? net$", "", line.text, flags=re.I)
        if name and re.match(r"deprec.*\b(in|to) (the )?(costs?|inventor)", line.text, re.I):
            inside.append(name)
        elif not base and re.match("deprec|deplet", text, re.I) and name:
            base = name
        elif base and re.match("depreciation", text, re.I) and name and name != base and not NOT_AMORTIZATION.search(line.text):
            extra.append(name)  # such as rental equipment, or a second business
        elif AMORTIZATION.match(text) and not NOT_AMORTIZATION.search(line.text) and name and name not in extra:
            extra.append(name)
    # lines of a cash-flow statement never overlap, so amortization on its own line is not in the other one
    return [base] + inside + [name for name in extra if name != base] if base else []


PROVISION = re.compile(r"^(total |net )?\(?(provisions?|pcl\b|recovery|reversal|benefit|credit loss expense)", re.I)
NOT_PROVISION = re.compile(r"\bafter\b|unfunded|off-balance|securities|income tax|commitments", re.I)


def provision_label(income_statement):
    """The printed charge for bad loans of a bank; a total beats its parts."""
    found = [l for l in income_statement if l.value is not None and PROVISION.search(l.text) and not NOT_PROVISION.search(l.text)
             and re.search("credit|loan|loss|pcl", l.text, re.I) and (l.standard or _own(l))]
    found.sort(key=lambda l: not re.match("total", l.text, re.I))
    return ("" if found[0].standard else "own:") + found[0].label if found else None


def cash_line(balance_sheet):
    """The printed cash line; without it, cash that is locked up could be counted. None when parts of the company
    each have their own line."""
    found = [l for l in balance_sheet if l.value is not None and l.standard and l.text.strip().lower() == "cash"]
    if found and any(l.value and re.match("restricted cash", l.text, re.I) for l in balance_sheet):
        return found[0]
    found = [l for l in balance_sheet if l.value is not None and l.standard and re.match(r"(total |unrestricted )?cash,? (and|&) (cash |temporary cash )?(equivalents?|investments)\b(?!.*restricted)", l.text, re.I)]
    return found[0] if len({l.value for l in found}) == 1 else None


CURRENT_INVESTMENTS = re.compile(r"^(total |other )?(short[- ]term |temporary |current )?(marketable (debt )?securities|investments)( and other)?(,? (current|net|at (estimated )?fair value))*$|^short[- ]term (marketable|investment)", re.I)


def current_investments_line(balance_sheet):
    """The printed investments among current assets, or None when there is no such line or no such part of the page."""
    ends = [i for i, l in enumerate(balance_sheet) if re.match("total current assets", l.text, re.I)]
    found = [l for l in balance_sheet[:ends[0]] if l.value and l.standard and CURRENT_INVESTMENTS.match(l.text)] if ends else []
    return found[0] if len(found) == 1 else None


# the cost of one business of several, next to another cost: not the whole cost of sales
PART_COST = re.compile("vacation|motorcycle|construction|site development|pharmacy|goods|product|services and other|restaurant|^cost of sales [(]exclusive", re.I)
OTHER_COST = re.compile("medical costs|data center|oil and gas production|cost of other|health ?care costs|consumer financing|financial services|water purchased|cost of (?!debt|goods|products?|sales|revenue|services?|merch)", re.I)

# costs of doing the work itself that stand next to the cost line: a gross profit without them looks too good
WORK_COST = re.compile(r"rent\W+cost of services|(direct|field) operating (costs|expenses)|(other )?operations? and maintenance|operating$|labor (and benefits|costs?)|labor$|billable expenses|club operations|technology costs", re.I)
NOT_COST = re.compile(r"(total )?(operating )?costs? and (operating )?expenses(?! applicable)|programming and", re.I)  # the total of all expenses, or a cable company's channels
END_OF_COSTS = re.compile(r"(income|profit|loss|earnings)\)?,? (\(\w+\) )?(from|before)\b|operating (income|profit|loss|\()", re.I)


def cost_label(income_statement, labels):
    """(label of the printed cost of sales, whether a cost label is only used for a part such as fuel or goods bought for resale)."""
    found = [l for l in income_statement if l.value is not None and l.standard and l.label in labels]
    whole = [l for l in found if re.search(r"\bcosts?\b", l.text, re.I) and not NOT_COST.match(l.text)]
    if len(whole) == 1 and re.search("food|beverage", whole[0].text, re.I) and any(l.value and re.match("operating expenses", l.text, re.I) for l in income_statement):
        return None, True
    if whole and PART_COST.search(whole[0].text) and any(l.value and l not in whole and OTHER_COST.match(l.text) for l in income_statement):
        return None, True
    whole.sort(key=lambda l: not re.match("total", l.text, re.I))
    ends = [i for i, l in enumerate(income_statement) if l.value is not None and END_OF_COSTS.search(l.text)]
    costs = income_statement[:ends[0]] if ends else income_statement
    totals = [i for i, l in enumerate(costs) if l in whole or l.value and re.match(r"total costs? of", l.text, re.I)]
    if any(l.value and WORK_COST.match(l.text) for l in costs[totals[-1] + 1 if totals else 0:]):
        return None, True
    return whole[0].label if whole else None, bool(found) and not whole


def cost_not_printed(income_statement, labels, facts, end):
    """Whether the cost labels are only used in a note, often for one business, and not for a line of the income statement."""
    lines = [l for l in income_statement if l.value]
    if not lines or any(l.standard and l.label in labels for l in lines):
        return False
    filed = [abs(fact.value) for label in labels for (_, last), fact in facts.flows(label).items() if last == end]
    _, wanted, other = LINES["cost_of_sales"]
    printed = [abs(l.value) for l in lines if re.search(wanted, l.text, re.I) and not re.search(other, l.text, re.I)]
    return bool(filed) and not any(abs(a - b) <= 0.001 * b for a in printed for b in filed)


SALES = re.compile(r"^(total |net |operating )*(revenues?|sales)(,? net| and sales)?(,? \(?notes?\b.*)?:?$", re.I)


def sales_label(income_statement):
    """The label of the printed total of sales."""
    found = [l for l in income_statement if l.value and SALES.match(l.text) and (l.standard or _own(l))]
    top = max(found, key=lambda l: l.value) if found else None
    return ("" if top.standard else "own:") + top.label if top else None


def mislabelled(income_statement):
    """Figures whose label sits on a line that says something else: gross profit on operating income, and
    operating income on a line that already has interest taken off."""
    wrong, interest = set(), False
    for line in income_statement:
        if line.value is None:
            continue
        interest = interest or line.standard and line.label in INTEREST
        if line.label == "GrossProfit" and re.search("operati", line.text, re.I) and not re.search("gross", line.text, re.I):
            wrong.add("gross_profit")
        if line.label == "OperatingIncomeLoss" and interest and not re.search("operati", line.text, re.I):
            wrong.add("operating_income")
    return wrong


def leaves_out_wear(income_statement, labels):
    """Whether the printed cost of sales says that depreciation is not in it."""
    found = [l.text for l in income_statement if l.value is not None and (l.label in labels or re.match(r"(total )?costs? of", l.text, re.I))]
    return bool(found) and any(re.search(r"(exclu\w+|before|without)\b.*deprec", t, re.I) for t in found)


LINES = {  # wide on purpose: a figure is only called "not reported" when nothing printed looks like it
    "sales": ("income statement", r"\b(revenues?|net sales|sales)\b", r"\bcosts?\b|expense|marketing|interest income|gain|loss|investment"),
    "cost_of_sales": ("income statement", r"\bcosts? of (goods|sales|revenues?|products?|services?|\w+ sales)|cost.* sold", r"excluded"),
    "pretax_income": ("income statement", r"before\b.*\btax", r"net of tax"),
    "interest": ("income statement", r"interest (and [\w ]+)?(expense|cost)|finance costs", r"non-?interest"),
    "depreciation": ("cash flow", r"deprec|deplet|amortiz", r"debt|financing|discount|premium|lease|right"),
    "deposits": ("balance sheet", r"\bdeposits\b", r"interest-bearing deposits (in|with)|due from|premium"),
    "capital_spending": ("cash flow", r"(purchase|addition|acquisition|payment|investment|expenditure|spending|capital).*(property|equipment|premises|plant|fixed assets|software)|capital expenditure|utility plant|cost of removal", r"proceeds from|accrued|unpaid|gain|loss|non-?cash|received"),
    "net_interest_income": ("income statement", r"^(total )?net interest income", r"\bafter\b|non-?interest"),
    "credit_provision": ("income statement", r"provision|credit loss|\bpcl\b", r"income tax|after"),
    "equity": ("balance sheet", r"^total .*(equity|capital|deficit)", r"liabilit"),
    "current_assets": ("balance sheet", r"^total current assets", r"$^"),
    "current_liabilities": ("balance sheet", r"^total current liabilities", r"$^"),
}


def printed_figures(statements):
    """{figure: whether the newest statements have a line that looks like it}, for the pages that were found."""
    found = {}
    for name, (page, wanted, other) in LINES.items():
        if page in statements:
            lines = [l.text for l in statements[page][1] if l.value is not None]
            found[name] = any(re.search(wanted, t, re.I) and not re.search(other, t, re.I) for t in lines)
    return found


def add_printed_labels(store, cik, company_facts, as_of, labels):
    """Adds printed labels the bulk file lacks: the company's own, and some standard ones it skips.
    They come from the newest report and, when that is a quarter, the last annual one."""
    if not labels:
        return company_facts
    reports = store.filings(cik, as_of, FORMS)
    annual = [r for r in reports if r[2] == "10-K"][:1]
    for filed, _, form, accession, document in reports[:1] + [r for r in annual if r != reports[0]]:
        for t in whole_company(read_instance(store, cik, accession, document)):
            name = ("own:" if t.family == "own" else "") + t.label
            if t.family in ("own", "us-gaap") and name in labels and t.start:
                units = company_facts["facts"].setdefault("us-gaap", {}).setdefault(name, {"units": {}})["units"]
                units.setdefault(t.unit, []).append(
                    {"start": t.start, "end": t.end, "val": t.value, "accn": accession, "form": form, "filed": filed})
    return company_facts
