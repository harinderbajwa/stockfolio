import unittest
from datetime import date

from filings.banks import LEVERAGE_ONLY, UNCLEAR, capital_ratio
from filings.companies import common_tickers
from filings.debt import CONFIRMED, FAILED, NO_DEBT, NOT_COMPARED, NOT_REPORTED, UNCERTAIN, confirm, read_debt
from filings.facts import MISSING, Facts, Figure, one_quarter, twelve_months, twelve_months_of_line
from filings.figures import Company
from filings.instance import Tagged, whole_company
from filings.lenders import own_debt
from filings.market import is_split, price_on, split_factor
from filings.printed import (
    capital_spending_labels, cash_line, cost_label, cost_not_printed, current_investments_line, depreciation_labels, interest_labels, leaves_out_wear, mislabelled,
    net_interest_label, printed_figures, provision_label, sales_label,
)
from filings.ratios import MIXED, NO_DEBT as RATIO_NO_DEBT, NO_MEANING, NOT_REPORTED as RATIO_NOT_REPORTED, SHORT_HISTORY, VALID, Inputs, ratios
from filings.restated import basis
from filings.shares import by_class, in_listed_shares, per_listed
from filings.statements import Line, kind_of, read_page


def row(end, value, start=None, filed="2026-10-30", form="10-Q", accession="A-1"):
    found = {"end": end, "val": value, "filed": filed, "form": form, "accn": accession}
    return {**found, "start": start} if start else found


def company_facts(**labels):
    return {"facts": {"us-gaap": {label: {"units": {"USD": rows}} for label, rows in labels.items()}}}


def usd(tag, value, text=""):
    return Line(text or tag, "us-gaap_" + tag, value)


class Periods(unittest.TestCase):
    rows = [
        row("2025-12-31", 100, "2025-01-01", "2026-02-10", "10-K", "A-K"),
        row("2025-09-30", 70, "2025-01-01", "2025-10-30"),
        row("2026-09-30", 90, "2026-01-01", "2026-10-30"),
    ]

    def test_year_plus_part_of_year(self):
        found = twelve_months(Facts(company_facts(Revenues=self.rows), "2026-12-01").flows("Revenues"), date(2026, 9, 30).toordinal())
        self.assertEqual(found.value, 120)
        self.assertEqual([(sign, fact.value) for sign, fact in found.parts], [(1, 100), (1, 90), (-1, 70)])

    def test_later_filings_are_not_seen(self):
        facts = Facts(company_facts(Revenues=self.rows), "2026-03-01")
        self.assertNotIn(90, [f.value for f in facts.flows("Revenues").values()])

    def test_proxy_statements_are_ignored(self):
        facts = Facts(company_facts(Revenues=[row("2025-12-31", 1, "2025-01-01", form="DEF 14A")]), "2026-12-01")
        self.assertFalse(facts.flows("Revenues"))

    def test_quarter_as_difference(self):
        rows = [row("2026-06-30", 50, "2026-01-01"), row("2026-09-30", 90, "2026-01-01")]
        found = one_quarter(Facts(company_facts(Revenues=rows), "2026-12-01").flows("Revenues"), date(2026, 9, 30).toordinal())
        self.assertEqual(found.value, 40)


class WrongPeriods(unittest.TestCase):
    """Two mistakes companies made in 2026, with made-up amounts."""

    @staticmethod
    def lines(**labels):
        return Facts(company_facts(**labels), "2026-12-01")

    @staticmethod
    def year_as_quarter(year, nine, with_year):
        rows = [row("2025-09-30", nine, "2025-01-01", "2025-10-30"), row("2025-12-31", year, "2025-10-01", "2026-02-10", "10-K", "A-K")]
        return rows + ([row("2025-12-31", year, "2025-01-01", "2026-02-10", "10-K", "A-K")] if with_year else [])

    def periods(self, facts, label):
        return {(date.fromordinal(a).isoformat(), date.fromordinal(b).isoformat()): f.value for (a, b), f in facts.flows(label).items()}

    def test_year_filed_as_its_last_quarter(self):
        facts = self.lines(Revenues=self.year_as_quarter(21865, 16217, False), OperatingIncomeLoss=self.year_as_quarter(2113, 1542, True))
        for label, nine, year in (("Revenues", 16217, 21865), ("OperatingIncomeLoss", 1542, 2113)):
            self.assertEqual(self.periods(facts, label), {("2025-01-01", "2025-09-30"): nine, ("2025-01-01", "2025-12-31"): year})

    def test_real_last_quarter_stays(self):
        # one line has different amounts for the quarter and the year, so the quarter is a quarter
        other = [row("2025-12-31", 571, "2025-10-01", "2026-02-10", "10-K", "A-K"), row("2025-12-31", 2113, "2025-01-01", "2026-02-10", "10-K", "A-K")]
        facts = self.lines(Revenues=self.year_as_quarter(21865, 16217, False), GrossProfit=self.year_as_quarter(2113, 1542, True), OperatingIncomeLoss=other)
        self.assertEqual(self.periods(facts, "Revenues")["2025-10-01", "2025-12-31"], 21865)

    def test_first_quarter_filed_as_the_year(self):
        def rows(year, quarter):
            return [row("2025-03-31", quarter, "2025-01-01", "2025-04-24"), row("2025-12-31", year, "2025-01-01", "2026-02-19", "10-K", "A-K"), row("2025-12-31", quarter, "2025-01-01", "2026-04-23", "10-Q", "A-Q")]
        two = self.lines(Revenues=rows(9102, 1831), CostOfRevenue=rows(6906, 1428))
        self.assertEqual(self.periods(two, "Revenues")["2025-01-01", "2025-12-31"], 9102)
        self.assertEqual(len(two.history("Revenues")[date(2025, 1, 1).toordinal(), date(2025, 12, 31).toordinal()]), 1)
        # one line alone may be a corrected amount
        one = self.lines(Revenues=rows(9102, 1831), CostOfRevenue=rows(6906, 1428)[:2])
        self.assertEqual(self.periods(one, "Revenues")["2025-01-01", "2025-12-31"], 1831)


class ChangedLabels(unittest.TestCase):
    new = [row("2025-09-30", 70000123, "2025-01-01"), row("2026-09-30", 90000000, "2026-01-01")]
    year = row("2025-12-31", 100000000, "2025-01-01", "2026-02-10", "10-K", "A-K")
    end = date(2026, 9, 30).toordinal()

    def total(self, old, avoid=(), label="InterestExpenseOther"):
        facts = Facts(company_facts(InterestAndDebtExpense=self.new, **{label: old}), "2026-12-01")
        return twelve_months_of_line(facts, "InterestAndDebtExpense", self.end, avoid)

    def test_labels_that_agree_are_one_line(self):
        self.assertEqual(self.total([row("2025-09-30", 70000123, "2025-01-01"), self.year]).value, 119999877)

    def test_net_interest_with_the_opposite_sign(self):
        found = self.total([row("2025-09-30", -70000123, "2025-01-01"), {**self.year, "val": -100000000}])
        self.assertEqual(found.value, 119999877)
        self.assertEqual(sum(times * fact.value for times, fact in found.parts), found.value)

    def test_interest_filed_with_both_signs(self):
        found = self.total([row("2025-09-30", -70000123, "2025-01-01"), {**self.year, "val": 100000000}], label="InterestExpense")
        self.assertFalse(found)  # one of the two signs must be wrong, and nothing says which
        facts = Facts(company_facts(InterestExpense=self.new, InterestExpenseNonoperating=[row("2025-09-30", -70000123, "2025-01-01"), self.year]), "2026-12-01")
        self.assertEqual(twelve_months_of_line(facts, "InterestExpense", self.end).value, 119999877)

    def test_labels_that_differ_or_mean_something_else_are_not_joined(self):
        self.assertFalse(self.total([row("2025-09-30", 70000124, "2025-01-01"), self.year]))
        self.assertFalse(self.total([row("2025-09-30", 70000123, "2025-01-01"), self.year], avoid={"InterestExpenseOther"}))

    def test_depreciation_alone_never_stands_for_the_whole(self):
        rows = [{**r, "val": v} for r, v in zip(self.new + [self.year], (5, 6, 7))]
        company = Company(1, {"facts": {"us-gaap": {**company_facts(Depreciation=rows)["facts"]["us-gaap"], "Assets": {"units": {"USD": [row("2026-09-30", 1)]}}}}}, "2026-12-01")
        self.assertEqual(company.depreciation(0, ["Depreciation"]).value, 8)
        self.assertFalse(company.depreciation(0, ["Depreciation", "AmortizationOfIntangibleAssets"]))


class StandIns(unittest.TestCase):
    def company(self, **labels):
        return Company(1, company_facts(Assets=[row("2026-09-30", 1)], **labels), "2026-12-01")

    def flow(self, year, before, now):
        return [row("2025-12-31", year, "2025-01-01", form="10-K"), row("2025-09-30", before, "2025-01-01"), row("2026-09-30", now, "2026-01-01")]

    def test_a_stand_in_is_not_smaller_than_the_printed_part_of_the_year(self):
        labels = {"PaymentsToAcquirePropertyPlantAndEquipment": [row("2026-09-30", 114, "2026-01-01")], "PaymentsToAcquireProductiveAssets": self.flow(50, 40, 20)}
        self.assertFalse(self.company(**labels).capital_spending(0, (["PaymentsToAcquirePropertyPlantAndEquipment"], [])))

    def test_net_income_without_outside_owners(self):
        labels = {"ProfitLoss": self.flow(100, 80, 90), "NetIncomeLossAvailableToCommonStockholdersBasic": self.flow(70, 60, 65), "NetIncomeLossAttributableToNoncontrollingInterest": self.flow(30, 20, 25)}
        self.assertEqual(self.company(**labels).net_income().value, 75)
        self.assertEqual(self.company(**labels).whole_net_income().value, 110)

    def test_profit_before_tax_from_net_income(self):
        labels = {"NetIncomeLoss": self.flow(100, 80, 90), "IncomeTaxExpenseBenefit": self.flow(20, 15, 18)}
        self.assertEqual(self.company(**labels).pretax().value, 133)
        pretax = "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest"
        self.assertFalse(self.company(**labels, **{pretax: [row("2026-09-30", 300, "2026-01-01")]}).pretax())


class Pages(unittest.TestCase):
    page = """<table><tr><th class="tl" colspan="1"><strong>BALANCE SHEETS - USD ($)<br> $ in Thousands</strong></th></tr>
    <tr><td class="pl"><a onclick="Show.showAR( this, 'defref_us-gaap_Assets', window );">Total assets</a></td><td class="fn"><sup>[1]</sup></td><td class="nump">$ 1,250.5</td><td>9</td></tr>
    <tr><td class="pl"><a onclick="Show.showAR( this, 'defref_us-gaap_OtherLiabilities', window );">Other</a></td><td class="num">(3)</td><td>9</td></tr></table>"""

    def test_scale_sign_and_footnotes(self):
        _, lines = read_page(self.page)
        self.assertEqual([(l.label, l.value) for l in lines], [("Assets", 1250500.0), ("OtherLiabilities", -3000.0)])

    def test_income_and_comprehensive_income_on_one_page(self):
        lines = [usd("Revenues", 5), usd("NetIncomeLoss", 1), usd("ComprehensiveIncomeNetOfTax", 1), usd("EarningsPerShareBasic", 1)]
        self.assertEqual(kind_of(lines), "income statement")

    def test_changes_in_equity_are_not_an_income_statement(self):
        self.assertIsNone(kind_of([usd("NetIncomeLoss", 1), usd("Revenues", 5), usd("StockIssuedDuringPeriodValueNewIssues", 1)]))


class Debt(unittest.TestCase):
    def sheet(self, *liabilities, total):
        return read_debt("R2.htm", "A-1", [
            usd("Assets", 1000, "Total assets"), *liabilities, usd("Liabilities", total, "Total liabilities"),
            Line("Stockholders' equity:", "us-gaap_StockholdersEquityAbstract", None), usd("StockholdersEquity", 1000 - total), usd("LiabilitiesAndStockholdersEquity", 1000),
        ])

    def test_zero_only_when_every_line_adds_up(self):
        whole = self.sheet(usd("AccountsPayableCurrent", 100, "Accounts payable"), usd("OtherLiabilities", 200, "Other"), total=300)
        self.assertEqual(confirm(MISSING, whole, 1000, 0)[1], NO_DEBT)
        self.assertEqual(confirm(MISSING, whole, 1000, 0)[0].value, 0)
        part = self.sheet(usd("AccountsPayableCurrent", 100, "Accounts payable"), total=300)
        self.assertEqual(confirm(MISSING, part, 1000, 0), (MISSING, NOT_REPORTED))

    def test_interest_contradicts_no_debt(self):
        whole = self.sheet(usd("OtherLiabilities", 300, "Other"), total=300)
        self.assertEqual(confirm(MISSING, whole, 1000, 20), (MISSING, FAILED))

    def test_printed_lines_replace_incomplete_labels(self):
        whole = self.sheet(usd("LongTermDebtCurrent", 40, "Current portion of long-term debt"), usd("LongTermDebtNoncurrent", 60, "Long-term debt"), usd("OtherLiabilities", 200, "Other"), total=300)
        found, status = confirm(Figure(60), whole, 1000, 5)
        self.assertEqual((found.value, status), (100, CONFIRMED))

    def test_page_that_does_not_add_up_only_warns(self):
        part = self.sheet(usd("LongTermDebtNoncurrent", 60, "Long-term debt"), total=300)
        self.assertEqual(confirm(Figure(100), part, 1000, 5)[1], UNCERTAIN)
        self.assertEqual(confirm(Figure(100), None, 1000, 5)[1], NOT_COMPARED)

    def test_things_that_only_sound_like_debt(self):
        for text in ("Floor plan notes payable", "Operating lease obligations", "Accounts and notes payable", "Accrued interest on long-term debt", "Pension and other long-term obligations"):
            whole = self.sheet(Line(text, "abc_Something", 300), total=300)
            self.assertEqual(whole.debt, 0, text)

    def test_subtotals_are_not_added_twice(self):
        whole = self.sheet(usd("SeniorNotes", 100, "Senior notes"), usd("SecuredDebt", 50, "Term loan"), usd("LongTermDebt", 150, "Total debt"), usd("OtherLiabilities", 50, "Other"), total=200)
        self.assertEqual((whole.adds_up, whole.debt), (True, 150))

    def test_equity_printed_before_debt(self):
        found = read_debt("R2.htm", "A-1", [
            usd("Assets", 1000, "Total assets"), usd("CommonStockValue", 100, "Common stock"), usd("StockholdersEquity", 400, "Total common equity"),
            usd("LongTermDebtNoncurrent", 350, "Long-term debt"), usd("X", 750, "Total capitalization"), usd("OtherLiabilities", 250, "Other"), usd("LiabilitiesAndStockholdersEquity", 1000)])
        self.assertEqual((found.adds_up, found.debt), (True, 350))


class Lenders(unittest.TestCase):
    def test_lending_arm_is_left_out(self):
        axis = lambda member: (("BusinessGroupAxis", member),)
        tagged = [
            Tagged("us-gaap", "DebtCurrent", "USD", None, "2026-09-30", 5, axis("AutomotiveMember")),
            Tagged("us-gaap", "LongTermDebtAndCapitalLeaseObligations", "USD", None, "2026-09-30", 150, axis("AutomotiveMember")),
            Tagged("us-gaap", "DebtCurrent", "USD", None, "2026-09-30", 400, axis("GmFinancialMember")),
        ]
        self.assertEqual(own_debt(tagged, 1467858, "A-1", "2026-09-30").value, 155)
        self.assertFalse(own_debt(tagged, 1467858, "A-1", "2026-06-30"))


class Shares(unittest.TestCase):
    def count(self, name, value, label="EntityCommonStockSharesOutstanding", start=None):
        return Tagged("dei", label, "shares", start, "2026-09-30", value, (("StatementClassOfStockAxis", name),) if name else ())

    def test_classes_are_added_without_preferred(self):
        tagged = [self.count("CommonClassAMember", 10), self.count("CommonClassBMember", 5), self.count("SeriesAPreferredStockMember", 99)]
        self.assertEqual(by_class(tagged, "A-1", 1).value, 15)

    def test_berkshire(self):
        tagged = [self.count("CommonClassAMember", 2), self.count("CommonClassBMember", 100)]
        self.assertEqual(by_class(tagged, "A-1", 1067983).value, 3100)

    def test_diluted_count_that_includes_converted_classes(self):
        tagged = [self.count("CommonClassAMember", 100), self.count("CommonClassAMember", 112, "WeightedAverageNumberOfDilutedSharesOutstanding", "2026-07-01")]
        self.assertEqual(by_class(tagged, "A-1", 1).value, 112)


class ListedShares(unittest.TestCase):
    page = "<td>Title of 12(b) Security</td><td>{}</td><td>Trading Symbol</td><td>X</td>"

    def test_depositary_shares(self):
        for title, times in [("Common stock", 1), ("American Depositary Shares, each representing 13 Ordinary Shares", 13), ("American Depositary Shares", None),
                             ("American Depositary Shares, each ADS representing the right to receive twenty (20) Ordinary Shares", 20),
                             ("Depositary Shares, each representing 1/1000th of a share of Preferred Stock", 1), ("American Depositary Shares, each representing one ordinary share", 1)]:
            self.assertEqual(per_listed(self.page.format(title)), times, title)

    def test_count_in_listed_shares(self):
        self.assertEqual(in_listed_shares(Figure(1300), 13, Figure(1350)).value, 100)
        self.assertEqual(in_listed_shares(Figure(100), 13, Figure(1350)).value, 100)  # already counted that way
        self.assertFalse(in_listed_shares(Figure(100), None, Figure(100)))

    def test_total_listed_as_a_class(self):
        count = lambda name, value: Tagged("dei", "EntityCommonStockSharesOutstanding", "shares", None, "2026-10-30", value, (("ClassAxis", name),))
        self.assertEqual(by_class([count("AAndB", 30), count("A", 20), count("B", 10)], "A-1", 1).value, 30)
        self.assertEqual(by_class([count("A", 25), count("BOne", 4), count("BTwo", 4)], "A-1", 1).value, 29)


class Splits(unittest.TestCase):
    def test_spin_offs_are_not_splits(self):
        self.assertTrue(is_split(4) and is_split(1.5) and is_split(1 / 8))
        self.assertFalse(is_split(1.243) or is_split(1.0) or is_split(0))

    def test_only_splits_after_the_filing(self):
        splits = [["2024-06-01", 2.0], ["2026-08-01", 3.0], ["2027-01-01", 5.0]]
        self.assertEqual(split_factor(splits, "2026-05-01", "2026-12-22"), 3)


class WholeCompany(unittest.TestCase):
    def test_price_of_an_older_day(self):
        found = {"month_ends": {"2025-11": 40.0, "2025-12": 50.0}, "splits": [["2026-03-02", 2.0]]}
        self.assertEqual(price_on(found, "2025-12-10"), 80)  # in shares before the later split
        self.assertEqual(price_on(found, "2025-12-22"), 100)
        self.assertIsNone(price_on(found, "2025-10-02"))

    def tag(self, value, *breakdown):
        return Tagged("us-gaap", "InterestExpenseNonoperating", "USD", "2025-01-01", "2025-12-31", value, breakdown)

    def test_breakdowns_that_give_the_total(self):
        party = "RelatedPartyTransactionsByRelatedPartyAxis"
        found = whole_company([self.tag(60, (party, "NonrelatedPartyMember")), self.tag(2, (party, "RelatedPartyMember"))])
        self.assertEqual([t.value for t in found], [62])
        found = whole_company([self.tag(65, ("LegalEntityAxis", "ParentMember")), self.tag(65, ("LegalEntityAxis", "PartnershipMember"))])
        self.assertEqual([t.value for t in found], [65])

    def test_other_breakdowns_do_not_stand_in(self):
        self.assertEqual(whole_company([self.tag(65, ("LegalEntityAxis", "ParentMember")), self.tag(60, ("LegalEntityAxis", "PartnershipMember"))]), [])
        self.assertEqual(whole_company([self.tag(17, ("RealEstatePropertiesAxis", "UnconsolidatedPropertiesMember"))]), [])
        whole = self.tag(70)
        self.assertEqual(whole_company([whole, self.tag(65, ("RelatedPartyTransactionsByRelatedPartyAxis", "NonrelatedPartyMember"))]), [whole])


class NotWear(unittest.TestCase):
    def test_rented_goods_and_rent_are_left_out(self):
        page = [usd("DepreciationOfLeasedMerchandise", 90, "Depreciation of leased merchandise"), usd("Depreciation", 10, "Depreciation of property and software development costs"),
                usd("AmortizationOfIntangibleAssets", 4, "Amortization and impairment of intangible assets"), usd("OperatingLeaseAmortization", 7, "Amortization of right-of-use assets")]
        self.assertEqual(depreciation_labels(page), ["Depreciation", "AmortizationOfIntangibleAssets"])


class Restated(unittest.TestCase):
    """A business sold in 2026: the newest report shows nine months of 2025 without it."""
    nine, now = ("2025-01-01", "2025-09-30"), ("2026-01-01", "2026-09-30")

    def verdict(self, year, first, again, *more):
        rows = [row("2025-09-30", first, "2025-01-01", filed="2025-11-01"), row("2025-12-31", year, "2025-01-01", filed="2026-02-20"),
                row("2025-09-30", again, "2025-01-01", filed="2026-11-01"), row("2026-09-30", 90, "2026-01-01", filed="2026-11-01"), *more]
        facts = Facts(company_facts(Revenues=rows), "2026-12-01")
        return basis(facts, twelve_months(facts.flows("Revenues"), date(2026, 9, 30).toordinal()))

    def test_year_with_the_sold_business(self):
        self.assertIs(self.verdict(200, 150, 80), False)

    def test_year_already_without_it(self):
        self.assertIs(self.verdict(107, 150, 80), True)

    def test_change_that_came_after_the_annual_report(self):
        quarter = [row("2025-03-31", 40, "2025-01-01", filed="2025-05-01"), row("2025-03-31", 40, "2025-01-01", filed="2026-05-01")]
        self.assertIs(self.verdict(107, 150, 80, *quarter), False)

    def test_nothing_shown_again(self):
        self.assertIsNone(self.verdict(200, 150, 150))


class Lines(unittest.TestCase):
    def test_labels_on_lines_that_say_something_else(self):
        page = [usd("GrossProfit", 40, "Income from operations"), usd("InterestExpense", 5, "Interest expense"), usd("OperatingIncomeLoss", 35, "Income before other items")]
        self.assertEqual(mislabelled(page), {"gross_profit", "operating_income"})
        page = [usd("GrossProfit", 40, "Gross profit"), usd("OperatingIncomeLoss", 35, "Operating income"), usd("InterestExpense", 5, "Interest expense")]
        self.assertEqual(mislabelled(page), set())

    def test_printed_total_of_sales(self):
        page = [usd("RevenueFromContractWithCustomerExcludingAssessedTax", 90, "Product sales"), usd("Revenues", 97, "Total revenues"), usd("OtherIncome", 200, "Total other income")]
        self.assertEqual(sales_label(page), "Revenues")

    def test_cash_apart_from_restricted_cash(self):
        page = [usd("Cash", 34, "Cash"), usd("RestrictedCash", 201, "Restricted cash"), usd("CashAndRestricted", 235, "Total cash and restricted cash")]
        self.assertEqual(cash_line(page).value, 34)

    def test_investments_among_current_assets(self):
        total = usd("AssetsCurrent", 500, "Total current assets")
        self.assertEqual(current_investments_line([usd("ShortTermInvestments", 12, "Short-term investments"), total]).value, 12)
        self.assertIsNone(current_investments_line([total, usd("LongTermInvestments", 12, "Investments")]))


class Printed(unittest.TestCase):
    def test_spending_lines(self):
        lines = [
            usd("NetCashProvidedByUsedInOperatingActivities", 90), usd("PaymentsToAcquirePropertyPlantAndEquipment", -10), usd("PaymentsToAcquireBusinessesNetOfCashAcquired", -50),
            Line("Investment in software", "ibm_PaymentsToAcquireAndDevelopSoftware", -4), Line("Proceeds from sale of property and equipment", "x_Sale", 3),
            usd("NetCashProvidedByUsedInInvestingActivities", -61)]
        self.assertEqual(capital_spending_labels(lines), (["PaymentsToAcquirePropertyPlantAndEquipment"], ["own:PaymentsToAcquireAndDevelopSoftware"]))

    def test_interest_lines(self):
        self.assertEqual(interest_labels([usd("InterestExpenseDebt", 5), usd("InterestExpense", 7)]), ["InterestExpense"])
        self.assertEqual(interest_labels([usd("InterestExpenseDebt", 5, "Interest on long-term debt"), usd("InterestExpenseNonoperating", 7, "Total interest charges")]), ["InterestExpenseNonoperating"])
        self.assertEqual(interest_labels([Line("Interest expense, net", "ecl_InterestExpenseNet", 5)]), ["own:InterestExpenseNet"])
        self.assertEqual(interest_labels([usd("InterestIncomeExpenseNonoperatingNet", 5, "Interest income (expense), net")]), [])


    def test_net_interest(self):
        self.assertEqual(net_interest_label([usd("InterestIncomeExpenseNonoperatingNet", 5, "Interest expense, net")]), "InterestIncomeExpenseNonoperatingNet")
        self.assertIsNone(net_interest_label([usd("InterestIncomeExpenseNonoperatingNet", 5, "Interest income, net")]))

    def test_depreciation_and_separate_amortization(self):
        separate = [usd("Depreciation", 10, "Depreciation"), usd("AmortizationOfIntangibleAssets", 4, "Amortization of acquired intangible assets"), usd("AmortizationOfFinancingCosts", 1, "Amortization of debt issuance costs")]
        self.assertEqual(depreciation_labels(separate), ["Depreciation", "AmortizationOfIntangibleAssets"])
        together = [usd("DepreciationDepletionAndAmortization", 14, "Depreciation and amortization"), separate[1]]
        self.assertEqual(depreciation_labels(together), ["DepreciationDepletionAndAmortization", "AmortizationOfIntangibleAssets"])
        self.assertEqual(depreciation_labels(together[:1] + [usd("AmortizationOfAboveAndBelowMarketLeases", 2, "Amortization of intangible assets to income")]), ["DepreciationDepletionAndAmortization"])
        split = [usd("DepreciationDepletionAndAmortization", 10, "Depreciation and amortization, excluding amortization of intangible assets"), usd("AmortizationOfIntangibleAssets", 4, "Intangible asset amortization")]
        self.assertEqual(depreciation_labels(split), ["DepreciationDepletionAndAmortization", "AmortizationOfIntangibleAssets"])

    def test_depreciation_inside_cost_of_sales(self):
        lines = [usd("DepreciationAndAmortization", 7, "Depreciation and amortization"), Line("Depreciation included in cost of goods sold", "abc_Inside", 4)]
        self.assertEqual(depreciation_labels(lines), ["DepreciationAndAmortization", "own:Inside"])

    def test_loan_losses(self):
        lines = [usd("InterestIncomeExpenseAfterProvisionForLoanLoss", 9, "Net interest income after provision for loan losses"), Line("Provision for credit losses", "abc_Loss", 1)]
        self.assertEqual(provision_label(lines), "own:Loss")

    def test_a_label_that_changed_during_the_year(self):
        rows = {"InterestExpense": [row("2025-12-31", 40, "2025-01-01", form="10-K")], "InterestExpenseNonoperating": [row("2026-09-30", 5, "2026-01-01"), row("2025-09-30", 38, "2025-01-01")],
                "InterestExpenseDebt": [row("2025-12-31", 14, "2025-01-01", form="10-K"), row("2026-09-30", 2, "2026-01-01"), row("2025-09-30", 13, "2025-01-01")]}
        company = Company(1, company_facts(Assets=[row("2026-09-30", 1)], **rows), "2026-12-01")
        self.assertEqual(company.interest(0, ["InterestExpenseNonoperating"]).value, 7)


    def test_cash_without_what_is_locked_up(self):
        free, locked = usd("CashAndCashEquivalentsAtCarryingValue", 90, "Cash and cash equivalents"), usd("Cash", 100, "Cash, cash equivalents and restricted cash")
        self.assertEqual(cash_line([locked, free]), free)
        self.assertIsNone(cash_line([free, usd("Cash", 5, "Cash and cash equivalents")]))

    def test_cost_of_sales(self):
        labels = ["CostOfRevenue", "CostOfGoodsAndServicesSold"]
        self.assertEqual(cost_label([usd("CostOfRevenue", 9, "Cost of revenue")], labels), ("CostOfRevenue", False))
        self.assertEqual(cost_label([usd("CostOfRevenue", 9, "Purchased fuel")], labels), (None, True))
        rent = [usd("CostOfRevenue", 9, "Cost of services"), usd("OperatingLeaseExpense", 2, "Rent - cost of services")]
        self.assertEqual(cost_label(rent, labels), (None, True))
        drugs = [usd("CostOfRevenue", 9, "Cost of products sold"), usd("PolicyholderBenefitsAndClaimsIncurredNet", 4, "Health care costs")]
        self.assertEqual(cost_label(drugs, labels), (None, True))
        self.assertEqual(cost_label([usd("CostOfRevenue", 20, "Costs and expenses")], labels), (None, True))
        # labor above a subtotal is in it, labor below is not
        self.assertEqual(cost_label([usd("LaborAndRelatedExpense", 5, "Labor"), usd("CostOfRevenue", 9, "Total cost of revenues")], labels), ("CostOfRevenue", False))
        self.assertEqual(cost_label([usd("CostOfRevenue", 9, "Cost of sales"), usd("LaborAndRelatedExpense", 5, "Labor and benefits")], labels), (None, True))
        self.assertTrue(leaves_out_wear([usd("CostOfRevenue", 9, "Cost of revenue (exclusive of depreciation)")], labels))
        self.assertFalse(leaves_out_wear([usd("CostOfRevenue", 9, "Cost of revenue")], labels))

    def test_cost_of_sales_only_in_a_note(self):
        facts = Facts({"facts": {"us-gaap": {"CostOfRevenue": {"units": {"USD": [
            {"start": "2026-07-01", "end": "2026-09-30", "val": 7, "accn": "a", "form": "10-Q", "filed": "2026-11-01"}]}}}}}, "2026-12-01")
        end = date(2026, 9, 30).toordinal()
        self.assertTrue(cost_not_printed([usd("CostsAndExpenses", 40, "Total costs and expenses")], ["CostOfRevenue"], facts, end))
        self.assertFalse(cost_not_printed([usd("CostOfRevenue", 7, "Cost of revenue")], ["CostOfRevenue"], facts, end))
        self.assertFalse(cost_not_printed([usd("CostDirectMaterial", 7, "Cost of sales")], ["CostOfRevenue"], facts, end))

    def test_a_printed_line_is_not_called_unreported(self):
        found = printed_figures({"balance sheet": ("R2.htm", [usd("Own", 5, "Customer deposits"), usd("Assets", 9, "Total assets")])})
        self.assertTrue(found["deposits"])
        self.assertFalse(found["current_assets"])
        self.assertNotIn("sales", found)  # that page was not found


class Equity(unittest.TestCase):
    whole = "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"

    def company(self, **labels):
        return Company(1, company_facts(**{l: [row("2026-09-30", v)] for l, v in {"Assets": 500, **labels}.items()}), "2026-12-01")

    def test_outside_owners_are_taken_off_the_total(self):
        found = self.company(**{self.whole: 100, "MinorityInterest": 30}).equity()
        self.assertEqual(found.value, 70)
        self.assertEqual([(times, fact.value) for times, fact in found.parts], [(1, 100), (-1, 30)])

    def test_own_label_comes_first(self):
        self.assertEqual(self.company(**{self.whole: 100, "MinorityInterest": 30, "StockholdersEquity": 71}).equity().value, 71)
        self.assertEqual(self.company(PartnersCapital=50).equity().value, 50)


class BankCapital(unittest.TestCase):
    name = "PARK NATIONAL CORP /OH/"

    def tag(self, label, value, *members, end="2026-09-30"):
        return Tagged("us-gaap", label, "pure" if value < 100 else "USD", None, end, value, tuple(("Axis", m) for m in members))

    def ratio(self, value, *members, **more):
        return self.tag("CommonEquityTierOneCapitalRatio", value, *members, **more)

    def test_the_bank_never_stands_in_for_the_company(self):
        self.assertEqual(capital_ratio([self.ratio(0.13, "SubsidiariesMember"), self.ratio(0.11, "ParentCompanyMember")], self.name)[0], 0.11)
        self.assertEqual(capital_ratio([self.ratio(0.13, "ParkNationalBankMember"), self.ratio(0.12, "ParkMember")], self.name)[0], 0.12)
        self.assertEqual(capital_ratio([self.ratio(0.13, "ParkNationalBankMember"), self.ratio(0.12)], self.name)[0], 0.12)
        self.assertIsNone(capital_ratio([self.ratio(0.13, "ParkNationalBankMember")], self.name)[0])
        self.assertEqual(capital_ratio([self.ratio(0.13)], self.name), (None, [], UNCLEAR))
        self.assertEqual(capital_ratio([self.ratio(0.13)], "ZIONS BANCORPORATION, NATIONAL ASSOCIATION /UT/")[0], 0.13)

    def test_what_the_rules_ask_for_is_not_the_ratio(self):
        self.assertEqual(capital_ratio([self.ratio(0.045, "ParentCompanyMember"), self.ratio(0.07, "StandardizedApproachMember", "ParentCompanyMember"),
                                        self.tag("CommonEquityTier1CapitaltoRiskWeightedAssets", 0.14, "ParentCompanyMember")], self.name)[0], 0.14)

    def test_the_lower_of_two_ways_counts(self):
        tags = [self.ratio(0.134, "ParentCompanyMember", "AdvancedApproachMember"), self.ratio(0.11, "ParentCompanyMember", "StandardizedApproachMember")]
        self.assertEqual(capital_ratio(tags, self.name)[0], 0.11)

    def test_percent_and_worked_out(self):
        self.assertAlmostEqual(capital_ratio([self.ratio(13.4, "ParentCompanyMember")], self.name)[0], 0.134)
        tags = [self.tag("TierOneRiskBasedCapital", 1.2e9, "ParentCompanyMember"), self.tag("TierOneRiskBasedCapitalToRiskWeightedAssets", 0.12, "ParentCompanyMember"),
                self.tag("CommonEquityTierOneCapital", 1.1e9, "ParentCompanyMember")]
        self.assertAlmostEqual(capital_ratio(tags, self.name)[0], 0.11)

    def test_a_table_that_contradicts_itself(self):
        tags = [self.ratio(0.13, "ParentCompanyMember"), self.tag("TierOneRiskBasedCapitalToRiskWeightedAssets", 0.12, "ParentCompanyMember")]
        self.assertIsNone(capital_ratio(tags, self.name)[0])

    def test_small_banks_with_only_a_leverage_ratio(self):
        self.assertEqual(capital_ratio([self.tag("TierOneLeverageCapitalToAverageAssets", 0.1, "ParentCompanyMember")], self.name)[2], LEVERAGE_ONLY)


class Companies(unittest.TestCase):
    def test_preferred_and_foreign_listings_are_left_out(self):
        listed = {"data": [[1, "One", "ONE-PA", "NYSE"], [1, "One", "ONE", "NYSE"], [2, "Two", "TWO-PB", "NYSE"], [3, "Three", "THR", "OTC"]]}
        self.assertEqual(list(common_tickers(listed).values()), [("ONE", "NYSE", "One")])


class Ratios(unittest.TestCase):
    def inputs(self, figures, first="2010-12-31"):
        company = Company(1, company_facts(Assets=[row(first, 1, filed="2011-02-01"), row("2026-09-30", 1000)]), "2026-12-01")
        names = "sales cost_of_sales gross_profit operating_income pretax_income income_tax net_income operating_cash_flow capital_spending interest depreciation impairments acquisitions property_gains assets equity cash short_term_investments current_assets current_liabilities goodwill other_intangibles preferred_stock debt diluted_shares market_value".split()
        return Inputs(company, {n: (lambda y, n=n: Figure(figures[n]) if y == 0 and n in figures else MISSING) for n in names})

    def by_name(self, inputs):
        return {r.name: r for r in ratios(inputs, "standard")}

    def test_no_debt(self):
        found = self.by_name(self.inputs(dict(debt=0, assets=1000, operating_income=5, operating_cash_flow=5, interest=1)))
        self.assertEqual((found["debt / assets"].value, found["debt / assets"].status), (0, VALID))
        self.assertEqual({found[n].status for n in ("interest coverage", "cash flow / debt")}, {RATIO_NO_DEBT})

    def test_unknown_debt_never_reads_as_zero(self):
        inputs = self.inputs(dict(assets=1000, market_value=500, sales=5e8))
        inputs.company.debt_status = "DEBT_NOT_REPORTED"
        found = self.by_name(inputs)
        self.assertIsNone(found["debt / assets"].value)
        self.assertEqual(found["sales / enterprise value"].status, RATIO_NOT_REPORTED)

    def test_ratios_without_meaning(self):
        found = self.by_name(self.inputs(dict(assets=1000, sales=5e6, operating_income=1, net_income=1, operating_cash_flow=5, capital_spending=1)))
        self.assertEqual(found["operating margin"].status, NO_MEANING)
        self.assertEqual(found["free cash flow / profit"].status, NO_MEANING)

    def test_young_company(self):
        found = self.by_name(self.inputs(dict(assets=1000, sales=5e8), first="2025-12-31"))
        self.assertEqual(found["sales growth a year, 3 years"].status, SHORT_HISTORY)

    def test_loss_with_debt_gets_the_worst_value(self):
        found = self.by_name(self.inputs(dict(assets=1000, debt=100, cash=10, operating_income=-50, depreciation=10)))["net debt / EBITDA"]
        self.assertEqual((found.value, found.raw, found.status), (15, None, VALID))

    def test_lender_debt_is_not_mixed(self):
        inputs = self.inputs(dict(assets=1000, debt=100))
        inputs.owns_lender = True
        self.assertEqual(self.by_name(inputs)["debt / assets"].status, MIXED)

    def test_every_ratio_names_its_figures(self):
        found = self.by_name(self.inputs(dict(assets=1000, debt=100)))["debt / assets"]
        self.assertEqual(found.uses, [("debt", 0), ("assets", 0)])


if __name__ == "__main__":
    unittest.main()
