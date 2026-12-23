"""Which labels make up each figure, and how a figure is read for a company on a day."""
from .facts import MISSING, Facts, Figure, add, balance_on, iso, one_quarter, twelve_months, twelve_months_of_line
from .restated import shown_anew

FIRST, LARGEST, SUM = "first label with a value", "largest", "sum of different labels"

# figure: (rule, labels in order of preference)
FLOWS = {
    "sales": (LARGEST, ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "SalesRevenueGoodsNet", "RevenuesNetOfInterestExpense", "RealEstateRevenueNet", "RegulatedAndUnregulatedOperatingRevenue", "OperatingLeasesIncomeStatementLeaseRevenue"]),
    "cost_of_sales": (FIRST, ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfServices"]),
    "gross_profit": (FIRST, ["GrossProfit"]),
    "operating_income": (FIRST, ["OperatingIncomeLoss"]),
    "net_income": (FIRST, ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"]),
    "operating_cash_flow": (FIRST, ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"]),
    "property_spending": (FIRST, ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"]),
    "property_spending_parts": (SUM, ["PaymentsToAcquireOtherPropertyPlantAndEquipment", "PaymentsToAcquireOilAndGasPropertyAndEquipment", "PaymentsToAcquireOilAndGasProperty", "PaymentsToExploreAndDevelopOilAndGasProperties", "PaymentsForCapitalImprovements", "PaymentsToAcquireMachineryAndEquipment"]),
    "software_spending": (SUM, ["PaymentsToDevelopSoftware", "PaymentsForSoftware", "PaymentsToAcquireSoftware"]),
    "depreciation": (FIRST, ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization", "OtherDepreciationAndAmortization", "Depreciation"]),
    "interest_expense": (FIRST, ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestAndDebtExpense", "InterestExpenseOperating"]),
    "interest_paid": (FIRST, ["InterestPaidNet", "InterestPaid"]),
    "income_tax": (FIRST, ["IncomeTaxExpenseBenefit"]),
    "pretax_income": (FIRST, ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"]),
    "net_interest_income": (FIRST, ["InterestIncomeExpenseNet"]),
    "noninterest_expense": (FIRST, ["NoninterestExpense"]),
    "noninterest_income": (FIRST, ["NoninterestIncome"]),
    "credit_provision": (FIRST, ["ProvisionForLoanLeaseAndOtherLosses", "ProvisionForCreditLossExpenseReversal", "ProvisionForLoanAndLeaseLosses", "ProvisionForLoanLossesExpensed", "FinancingReceivableExcludingAccruedInterestCreditLossExpenseReversal", "FinancingReceivableCreditLossExpenseReversal", "CreditLossExpenseReversal"]),
    "property_gains": (FIRST, ["GainLossOnSaleOfProperties", "GainsLossesOnSalesOfInvestmentRealEstate", "GainLossOnSaleOfRealEstateInvestmentPropertyNetOfApplicableIncomeTaxes", "GainLossOnDispositionOfAssets1"]),
    "acquisitions": (FIRST, ["PaymentsToAcquireBusinessesNetOfCashAcquired", "PaymentsToAcquireBusinessesAndInterestInAffiliates"]),
    "impairments": (LARGEST, ["AssetImpairmentCharges", "GoodwillImpairmentLoss", "GoodwillAndIntangibleAssetImpairment", "ImpairmentOfLongLivedAssetsHeldForUse", "ImpairmentOfIntangibleAssetsExcludingGoodwill"]),
}
WHOLE_EQUITY = ["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest"]
OUTSIDE_EQUITY = ["MinorityInterest", "PartnersCapitalAttributableToNoncontrollingInterest"]

BALANCES = {
    "assets": ["Assets"],
    "equity": ["StockholdersEquity", "PartnersCapital", "MembersEquity"] + WHOLE_EQUITY,
    "cash": ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "Cash"],
    "short_term_investments": ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "AvailableForSaleSecuritiesCurrent"],
    "current_assets": ["AssetsCurrent"],
    "current_liabilities": ["LiabilitiesCurrent"],
    "goodwill": ["Goodwill"],
    "other_intangibles": ["IntangibleAssetsNetExcludingGoodwill", "FiniteLivedIntangibleAssetsNet"],
    "deposits": ["Deposits"],
    "preferred_stock": ["PreferredStockValue"],
}
# pieces that debt is put together from
DEBT = {
    "all": ["DebtLongtermAndShorttermCombinedAmount"],
    "long_term_total": ["LongTermDebt", "LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities", "DebtAndCapitalLeaseObligations"],
    "long_term": ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "SeniorLongTermNotes", "ConvertibleNotesPayableNoncurrent"],
    "current_total": ["DebtCurrent"],
    "long_term_due": ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent", "ConvertibleDebtCurrent", "NotesPayableCurrent", "LoansPayableCurrent", "ConvertibleNotesPayableCurrent"],
    "short_term": ["ShortTermBorrowings", "CommercialPaper"],
    "instruments": ["DebtInstrumentCarryingAmount", "NotesPayable", "SeniorNotes", "ConvertibleNotesPayable", "UnsecuredDebt"],
}
DEBT_PARTS = ["ConvertibleDebtNoncurrent", "ConvertibleLongTermNotesPayable", "LongTermNotesPayable", "LongTermLineOfCredit", "LongTermLoansPayable", "LongTermNotesAndLoans", "SecuredLongTermDebt", "OtherLongTermDebtNoncurrent"]
SHARES = ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageLimitedPartnershipUnitsOutstandingDiluted", "WeightedAverageNumberOfLimitedPartnershipAndGeneralPartnershipUnitOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic"]
COST_WITHOUT_WEAR = ["CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization", "CostOfGoodsSoldExcludingDepreciationDepletionAndAmortization", "CostOfServicesExcludingDepreciationDepletionAndAmortization"]
TEN_YEARS = {"sales", "operating_income", "pretax_income", "interest_expense", "interest_paid", "net_income", "depreciation"}
QUARTERLY = ["sales", "operating_income", "net_income", "pretax_income", "interest_expense"]


def other_figures(name):
    """Labels that belong to another figure and not to this one."""
    return {l for n, (_, labels) in FLOWS.items() if n != name for l in labels} - set(FLOWS[name][1])


def pick(found, rule):
    """One figure from the labels that had a value."""
    if not found:
        return MISSING
    if rule == LARGEST:
        return max(found, key=lambda f: f.value)
    if rule == SUM:  # the same amount under two labels is counted once
        return add({f.value: f for f in found}.values())
    return found[0]


class Company:
    """All figures of one company as they were known on one day."""

    def __init__(self, cik, company_facts, as_of):
        self.cik = cik
        self.facts = Facts(company_facts, as_of)
        self.end = self.facts.last_balance_day()
        self.debt_status = None  # set once debt has been compared with the balance sheet
        self.costs_without_wear = False  # set when the newest income statement says its cost of sales leaves depreciation out
        self.costs_in_part = False  # set when it only prints, or labels, the cost of a part of its business
        self.mixed = set()  # (figure, years ago) left empty because its pieces come before and after a restatement
        self.reports_only_leverage = False  # small banks may leave the other capital ratios out
        self.prints = {}  # figure: whether the newest statements have a line for it, see printed.py

    @property
    def period_end(self):
        return iso(self.end) if self.end else None

    def _day(self, years_ago):
        return self.end - round(365.25 * years_ago)

    def has_label(self, name):
        """Whether the company used any label of a figure in the last two years."""
        if name == "diluted_shares":
            return True  # every listed company has to report it
        names = {"capital_spending": ["property_spending", "property_spending_parts"], "interest": ["interest_expense", "interest_paid"]}.get(name, [name])
        labels = [l for n in names for l in (FLOWS[n][1] if n in FLOWS else BALANCES.get(n, SHARES))]
        return self._recent(labels)

    def _recent(self, labels):
        recent = self.end - 730
        return any(e >= recent for l in labels for (_, e) in self.facts.flows(l)) or any(e >= recent for l in labels for e in self.facts.balances(l))

    def cost_without_wear(self):
        """Whether cost of sales is only given before depreciation, which would flatter gross profit."""
        return self.costs_without_wear or self._recent(COST_WITHOUT_WEAR)

    def flow(self, name, years_ago=0, labels=None):
        rule, listed = FLOWS[name]
        labels = labels or listed
        end = self._day(years_ago)
        found = [f for f in (twelve_months(self.facts.flows(label), end) for label in labels) if f]
        if found:
            return pick(found, rule)
        if rule == SUM:
            return MISSING
        for label in labels:
            same = twelve_months_of_line(self.facts, label, end, other_figures(name))
            if same:
                return same
        return self._joined(labels, end)

    def quarter(self, name, quarters_ago=0):
        rule, labels = FLOWS[name]
        end = self.end - round(91.3 * quarters_ago)
        return pick([f for f in (one_quarter(self.facts.flows(label), end) for label in labels) if f], rule)

    def balance(self, labels, years_ago=0):
        for label in labels:
            found = balance_on(self.facts.balances(label), self._day(years_ago))
            if found:
                return found
        return MISSING

    def goodwill(self, years_ago=0):
        """Some print goodwill only in the annual report. The last amount known then stands in for an older day,
        or a year without a purchase would look like one with a large takeover."""
        found = self.balance(BALANCES["goodwill"], years_ago)
        if found or not years_ago:
            return found
        day = self._day(years_ago)
        known = [f for label in BALANCES["goodwill"] for e, f in self.facts.balances(label).items() if day - 460 <= e <= day]
        return Figure(max(known, key=lambda f: f.end).value, "estimated", [(1, max(known, key=lambda f: f.end))], "last amount known on that day") if known else MISSING

    def equity(self, years_ago=0):
        """What belongs to the company's own shareholders. Some companies only label the total, and the share of
        outside owners in their subsidiaries, which is then taken off."""
        found = self.balance(BALANCES["equity"], years_ago)
        if found and found.parts[0][1].label in WHOLE_EQUITY:
            outside = self.balance(OUTSIDE_EQUITY, years_ago)
            if outside and outside.parts[0][1].end == found.parts[0][1].end:
                return Figure(found.value - outside.value, "read", found.parts + [(-1, outside.parts[0][1])], "without outside owners")
        return found

    def _printed(self, name, labels, years_ago):
        """Sum of the labels a company prints; missing when one of them can't be read for the full year."""
        end = self._day(years_ago)
        found = [twelve_months_of_line(self.facts, label, end, other_figures(name)) for label in labels]
        return add(found) if found and all(found) else MISSING

    def _joined(self, labels, end):
        """A company can change labels in the middle of a year. Without a shared period to prove it, labels are
        put together only when nothing contradicts it: no differing amounts, and the year fits the part of that year that is taken off again."""
        own = next((l for l in labels if any(abs(e - end) <= 10 for _, e in self.facts.flows(l))), None)
        if not own:
            return MISSING
        joined = dict(self.facts.flows(own))
        for other in labels:
            theirs = self.facts.flows(other)
            if all(theirs[k].value == joined[k].value for k in joined if k in theirs and k[1] > end - 800):
                joined = {**theirs, **joined}
        found = twelve_months(joined, end)
        pace = [abs(f.value) / (f.end - f.start) for times, f in found.parts if times < 0 or f.end - f.start > 340]
        return found if found and (not pace or max(pace) <= 2.5 * min(pace)) else MISSING

    def _as_printed(self, name, labels, years_ago):
        found = self._printed(name, labels, years_ago)
        return found or (self._joined([labels[0]] + FLOWS[name][1], self._day(years_ago)) if len(labels) == 1 else MISSING)

    def _newest(self, labels, years_ago):
        """The amounts under some labels for the longest period that ends on the day."""
        end, total = self._day(years_ago), 0
        for label in labels:
            near = [f for (_, e), f in self.facts.flows(label).items() if abs(e - end) <= 10 and f.end - f.start < 300]
            total += abs(max(near, key=lambda f: f.end - f.start).value) if near else 0
        return total

    def _covers(self, found, labels, years_ago):
        """A stand-in for a printed line can't be smaller than what that line already shows for part of the year."""
        return found if found and abs(found.value) >= 0.9 * self._newest(labels, years_ago) else MISSING

    def depreciation(self, years_ago=0, printed=()):
        found = self._as_printed("depreciation", printed, years_ago)
        if found or len(printed) < 2:
            return found or self._covers(self.flow("depreciation", years_ago), printed, years_ago)
        rest = self._printed("depreciation", printed[1:], years_ago)
        others = [l for l in FLOWS["depreciation"][1] if l not in printed]
        first = self._joined([printed[0]] + others, self._day(years_ago)) if rest else MISSING
        if first:  # the first line had another label in the last annual report
            return add([first, rest])
        # one of the printed lines can't be read: only a label for the whole will do
        return self.flow("depreciation", years_ago, [l for l in FLOWS["depreciation"][1] if "Amortization" in l and l not in printed])

    def pretax(self, years_ago=0):
        """Profit before tax. Trusts and partnerships often print net income only; the tax, if any, is added back."""
        found = self.flow("pretax_income", years_ago)
        if found:
            return found
        net, tax = self.flow("net_income", years_ago, ["ProfitLoss", "NetIncomeLoss"]), self.flow("income_tax", years_ago)
        if not net or not tax and self.has_label("income_tax"):
            return MISSING
        both = add([net, tax])
        # profit before tax is known for part of the year: net income can hold other things, such as a sold business
        day = self._day(years_ago)
        part = {}
        for label in FLOWS["pretax_income"][1]:
            part.update({k: f for k, f in self.facts.flows(label).items() if abs(k[1] - day) <= 10})
        for period, known in part.items():
            ours = [fact.value for times, fact in both.parts if times > 0 and (fact.start, fact.end) == period]
            if ours and abs(sum(ours) - known.value) > 0.1 * abs(known.value):
                return MISSING
        return Figure(both.value, "estimated", both.parts, "net income plus income tax")

    def sales(self, years_ago=0, printed=None):
        """The printed total. A label for only a part of it, such as contracts with customers, doesn't stand in."""
        found = self.flow("sales", years_ago)
        if not printed or years_ago:
            return found
        total = self._as_printed("sales", [printed], 0)
        if total and (not found or total.value > 1.01 * found.value):
            return total
        if found and not total:
            for times, fact in found.parts:
                whole = self.facts.flows(printed).get((fact.start, fact.end))
                if times > 0 and whole and whole.value > 1.01 * fact.value:
                    return MISSING
        return found

    def sales_shown_anew(self, years_ago):
        """Whether sales since then were later reported without a business that is sold, or with one that was added."""
        labels = {fact.label for years in (0, years_ago) for _, fact in self.flow("sales", years).parts}
        return shown_anew(self.facts, labels, self._day(years_ago) + 10)

    def cost_of_sales(self, years_ago=0, printed=None):
        return self.flow("cost_of_sales", years_ago, [printed] + FLOWS["cost_of_sales"][1] if printed else None)

    def net_income(self, years_ago=0):
        """What belongs to the company's own shareholders, without the share of outside owners in its subsidiaries."""
        found = self.flow("net_income", years_ago, ["NetIncomeLoss"])
        outside = ["NetIncomeLossAttributableToNoncontrollingInterest", "NetIncomeLossIncludingPortionAttributableToNonredeemableNoncontrollingInterest", "NetIncomeLossAttributableToRedeemableNoncontrollingInterest"]
        if not found and self._recent(outside):
            found = self.flow("net_income", years_ago, ["NetIncomeLossAvailableToCommonStockholdersBasic"])
        return found or self.flow("net_income", years_ago)

    def whole_net_income(self, years_ago=0):
        """Net income with the share of outside owners, for companies whose founders hold their part directly in the business."""
        return self.flow("net_income", years_ago, ["ProfitLoss"]) or self.net_income(years_ago)

    def capital_spending(self, years_ago=0, printed=([], [])):
        """Property and equipment, or its parts when there is no total, plus software the company capitalized."""
        main, software = printed
        labels = main
        main = self._as_printed("property_spending", labels, years_ago)
        if main and main.value < 0:  # a label of the company's own that counts money going out as negative
            main = Figure(-main.value, main.status, [(-times, fact) for times, fact in main.parts], main.note)
        main = main or self._covers(self.flow("property_spending", years_ago) or self.flow("property_spending_parts", years_ago), labels, years_ago)
        return add([main, self._printed("software_spending", software, years_ago) or (self._joined(software + FLOWS["software_spending"][1], self._day(years_ago)) if len(software) == 1 else MISSING) or self.flow("software_spending", years_ago)]) if main else MISSING

    def interest(self, years_ago=0, printed=(), net_label=None):
        """Interest expense. When only an amount after interest income is printed, or only the cash paid is known,
        that stands in for it, marked as an estimate."""
        found = self._as_printed("interest_expense", printed, years_ago)
        if not found:
            found = self.flow("interest_expense", years_ago)
            net = twelve_months_of_line(self.facts, net_label, self._day(years_ago), other_figures("interest_expense")) if net_label else MISSING
            # below zero means expense; interest on some of the debt can be less than the net amount
            if net and net.value < 0 and (not found or abs(found.value) < 0.95 * -net.value):
                found = Figure(net.value, "estimated", net.parts, "after interest income is taken off")
        if not found:
            paid = self.flow("interest_paid", years_ago)
            if not paid or abs(paid.value) < 0.6 * self._newest(printed or FLOWS["interest_expense"][1][:2], years_ago):
                return MISSING
            found = Figure(paid.value, "estimated", paid.parts, "interest paid in cash, not expense")
        return Figure(abs(found.value), found.status, found.parts, found.note)

    def diluted_shares(self, years_ago=0):
        """The shortest period that ends on the day, usually the last quarter."""
        end = self._day(years_ago)
        for label in SHARES:
            near = [(e - s, f) for (s, e), f in self.facts.flows(label, "shares").items() if abs(e - end) <= 10]
            if near:
                fact = min(near, key=lambda x: x[0])[1]
                basic = label == SHARES[-1]
                return Figure(fact.value, "estimated" if basic else "read", [(1, fact)], "count before dilution" if basic else "")
        return MISSING

    def labelled_debt(self, years_ago=0):
        """Debt as the labels give it. Several routes exist and labels leave pieces out, so the largest wins.

        The result still has to be compared with the printed balance sheet: see debt.py."""
        piece = {name: self.balance(labels, years_ago) for name, labels in DEBT.items()}
        short = piece["short_term"]
        due = piece["current_total"] or add([piece["long_term_due"], short])
        parts = add({f.value: f for f in (self.balance([label], years_ago) for label in DEBT_PARTS) if f}.values())
        routes = [piece["all"]]
        if piece["long_term_total"]:
            routes.append(add([piece["long_term_total"], short]))
        if piece["long_term"]:
            routes.append(add([piece["long_term"], due]))
        if not piece["long_term_total"] and not piece["long_term"]:
            if parts:
                routes.append(add([parts, due]))
            if piece["instruments"]:
                routes.append(add([piece["instruments"], short]))
        routes = [r for r in routes if r]
        return max(routes, key=lambda f: f.value) if routes else MISSING
