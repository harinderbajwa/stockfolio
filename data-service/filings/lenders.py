"""Manufacturers that own a lending business.

Their balance sheet mixes loans made to customers with the maker's own debt. The filings tag the
two apart, so the maker's own debt, cash and interest are read from the filing itself.
"""
import re

from .facts import MISSING, Fact, Figure, day
from .instance import read_instance

# SEC number: (name the filing gives the business without the lending arm, name of the lending arm)
LENDERS = {
    37996: ("CompanyExcludingFordCreditMember", "FordCreditMember"),
    1467858: ("AutomotiveMember", "GmFinancialMember"),
    18230: ("MachineryPowerEnergyMember", "FinancialProductsMember"),
    75362: ("TruckPartsAndOtherMember", "FinancialServicesMember"),
    315189: (None, None),  # Deere prints the split only in untagged tables: stays unknown
}
DEBT_ROUTES = (
    ("DebtLongtermAndShorttermCombinedAmount",),
    ("DebtAndFinanceLeaseLiabilities",),
    ("DebtandFinanceLeaseLiabilities",),
    ("DebtCurrent", "LongTermDebtAndCapitalLeaseObligations"),
    ("ShortTermBorrowings", "LongTermDebtAndCapitalLeaseObligationsCurrent", "LongTermDebtAndCapitalLeaseObligations"),
)
ANY_DEBT = re.compile(r"Debt|Borrowing|CommercialPaper|NotesPayable")


def own_debt(tagged, cik, accession, period_end, filed=""):
    """The maker's debt without the lending arm on the last day of the filing."""
    member, lender = LENDERS[cik]
    on_day = {}
    for t in tagged:
        if t.end == period_end and t.start is None and len(t.breakdown) == 1:
            on_day.setdefault(t.breakdown[0][1], {})[t.label] = t
    own, lent = on_day.get(member, {}), on_day.get(lender, {})
    fact = lambda t: Fact(f"{t.label} [{member}]", t.unit, None, day(t.end), t.value, "", filed, accession)
    # a line of zero is often left out, so the route that finds most is the complete one
    routes = [[own[label] for label in route if label in own] for route in DEBT_ROUTES if route[-1] in own]
    if routes:
        found = max(routes, key=lambda route: sum(t.value for t in route))
        return Figure(sum(t.value for t in found), "read", [(1, fact(t)) for t in found], "without the lending arm")
    # the maker's own balance sheet is tagged, all debt sits with the lending arm
    if {"Assets", "Liabilities"} <= set(own) and any(ANY_DEBT.search(l) for l in lent):
        if not any(re.search(r"^(Long|Short)Term(Debt|Borrow)|^Debt(Current|Long|And)|CommercialPaper|NotesPayable", l) for l in own):
            return Figure(0.0, "read", [(1, fact(own["Liabilities"])), (-1, fact(own["Liabilities"]))], "all debt belongs to the lending arm")
    return MISSING


def read_own_debt(store, cik, filing):
    filed, period_end, _, accession, document = filing
    if LENDERS[cik][0] is None:
        return MISSING
    return own_debt(read_instance(store, cik, accession, document), cik, accession, period_end, filed)
