import unittest
from datetime import date

from rating.app import pack, plain_figures
from rating.groups import grouped, groups, insurer_scores
from rating import gone
from rating.history import MOVES, band, endings, limits, market_value, moved, names, price_facts
from rating.model import FACTORS, LIMITED, NOT_ENOUGH, NOT_RATED, PARTIAL, RATIOS, SUFFICIENT, registry
from rating.odds import group, share, yearly
from rating.outcomes import bankrupt, chance_lower, distress, out_of_order, rank_correlation
from rating.past import large_enough
from rating.scoring import Company, factor_scores, industry, letters, places, rank, rate, score, status

from rating.update import changes, problems, report, worth_reading


def company(id, kind="standard", sic=3674, assets=None, value=None, **changed):
    names = {n for f in RATIOS.get(kind, {}).values() for n in f}
    ratios = {n: (float(id if value is None else value), "valid") for n in names}
    ratios.update({n.replace("_", " "): r for n, r in changed.items()})
    return Company(id, f"T{id}", kind, sic, assets or 1e9 + id, ratios, "2010-12-31", "2026-09-30")


class Rating(unittest.TestCase):
    def test_places_share_ties(self):
        self.assertEqual(places({"a": 1, "b": 2, "c": 2, "d": 4}), {"a": 25, "b": 62.5, "c": 62.5, "d": 100})

    def test_yearly_growth_is_read_from_one_report(self):
        def fact(year, value, filed):
            return {"form": "10-K", "accn": filed, "filed": filed, "start": f"{year}-01-01", "end": f"{year}-12-31", "val": value}
        rows = [fact(2019, 100e6, "2020-02-01"), fact(2018, 80e6, "2020-02-01"), fact(2020, 90e6, "2021-02-01"), fact(2019, 60e6, "2021-02-01"), fact(2020, 95e6, "2022-02-01")]
        found = yearly({"facts": {"us-gaap": {"Revenues": {"units": {"USD": rows}}}}})
        self.assertEqual([(filed, now, round(growth, 4)) for filed, _, now, growth in found], [("2020-02-01", 100e6, 0.25), ("2021-02-01", 90e6, 0.5)])  # 2019 was restated without a business that was sold

    def test_odds_groups(self):
        self.assertEqual(group({"growth": -0.1, "sales": 5e8}), (0, 0))
        self.assertEqual(group({"growth": 0.2, "sales": 1e9}), (4, 1))
        self.assertEqual(share([0, 0.1, 0.2, 0.3], 0.2), 0.5)

    def test_industry(self):
        self.assertEqual(industry(3674, 49), "Chips")
        self.assertEqual(industry(3674, 12), "BusEq")

    def test_closest_group_with_enough_peers(self):
        many = [company(i) for i in range(60)] + [company(100 + i, sic=2080) for i in range(5)]
        ranks = rank(many)
        self.assertEqual(ranks[1]["earnings / price"].level, "industry and size")
        self.assertEqual(ranks[1]["return on assets"].level, "industry")  # size is a real strength there
        self.assertEqual(ranks[100]["earnings / price"].level, "all")

    def test_groups_count_valid_values_only(self):
        few = [company(i, **({"earnings_/_price": (None, "not reported")} if i % 2 else {})) for i in range(60)]
        self.assertEqual(rank(few)[0]["earnings / price"].level, "industry")  # 15 valid in each half, 30 together
        self.assertIsNone(rank(few)[1]["earnings / price"].place)

    def test_missing_factor_never_raises_the_score(self):
        weak = {"Valuation": 20, "Growth": 20, "Profitability": 20, "Strength": 20}
        strong = {f: 90 for f in weak}
        self.assertAlmostEqual(score(weak), 20)
        self.assertAlmostEqual(score(strong), 0.875 * 90 + 0.125 * 50)

    def test_a_factor_needs_two_ratios(self):
        one = company(1, kind="reit")
        for name in RATIOS["reit"]["Quality"][:1]:
            one.ratios[name] = (None, "not reported")
        found = factor_scores([one], rank([one]))[1]
        self.assertIsNone(found["Quality"])
        self.assertIsNotNone(found["Growth"])

    def test_no_debt_is_not_a_gap(self):
        free = company(1, **{"interest coverage": (None, "not applicable: no debt"), "cash flow / debt": (None, "not applicable: no debt")})
        rated = rate([free] + [company(i) for i in range(2, 40)])
        self.assertEqual(rated.status[1], SUFFICIENT)
        self.assertAlmostEqual(rated.coverage[1], 100)

    def test_letters(self):
        cs = [company(i) for i in range(1, 101)]
        found = letters({c.id: c.id for c in cs}, cs, {c.id for c in cs})
        self.assertEqual("".join(found[i][0] for i in (10, 11, 30, 31, 70, 71, 90, 91, 100)), "EDDCCBBAA")

    def test_status(self):
        full = dict.fromkeys(FACTORS, 50)
        self.assertEqual(status(company(1), full, 100), SUFFICIENT)
        self.assertEqual(status(company(1), {**full, "Growth": None}, 100), PARTIAL)
        self.assertEqual(status(company(1), {**full, "Strength": None}, 100), NOT_ENOUGH)
        self.assertEqual(status(company(1), full, 59), NOT_ENOUGH)
        self.assertEqual(status(company(1, kind="insurer"), {}, 0), NOT_RATED)
        self.assertEqual(status(company(1, kind="bank", **{"CET1 ratio": (None, "not extracted")}), full, 95), LIMITED)
        young = company(1)
        young.first_day = "2024-06-30"
        self.assertEqual(status(young, full, 100), PARTIAL)

    def test_registry_lists_every_ratio(self):
        used = {n for k in RATIOS.values() for f in k.values() for n in f}
        self.assertEqual(set(registry()["ratios"]), used)


class Groups(unittest.TestCase):
    def test_two_years_together(self):
        now = {i: i for i in range(1, 11)}
        self.assertEqual("".join(grouped(now, now)[i][0] for i in now), "bbbmmmmttt")
        self.assertNotIn(1, grouped(now, {i: i for i in range(2, 11)}))
        self.assertEqual(grouped(now, {**now, 10: -20})[10], "bottom")

    def test_insurers(self):
        good, poor = (20, 100, 500, 80), (-5, 50, 500, 60)
        found = insurer_scores({1: good, 2: poor, 3: (None, 90, None, None)})
        self.assertEqual(found, {1: 100, 2: 50})  # the third has one of the four figures

    def test_each_kind_by_itself(self):
        banks = [company(i, kind="bank") for i in range(1, 41)]
        for c in banks:
            c.more["figures"] = {}
        insurers = [company(100 + i, kind="insurer", assets=1000) for i in range(10)]
        for i, c in enumerate(insurers):
            c.more["figures"] = {("net_income", 0): i, ("equity", 0): 100 + i, ("equity", 1): 100}
        found = groups(banks + insurers, banks + insurers)
        self.assertEqual(sum(g == "top" for id, (g, _) in found.items() if id >= 100), 3)
        self.assertEqual(found[109][0], "top")
        self.assertNotIn("Valuation", found[1][1])
        self.assertEqual(len(found), 50)


class PastRatings(unittest.TestCase):
    def test_distress_counts_only_what_came_within_two_years(self):
        day = "2015-06-30"
        then = {"ratings": {day: {"equity": 10, "period_end": "2015-03-31"}}, "negative_equity": [], "events": []}
        self.assertFalse(distress(then, day))
        self.assertTrue(distress({**then, "negative_equity": ["2016-12-31"]}, day))
        self.assertFalse(distress({**then, "negative_equity": ["2015-03-31", "2017-09-30"]}, day))
        self.assertTrue(bankrupt({**then, "events": [("2017-06-30", "8-K", "1.03,9.01")]}, day))
        self.assertFalse(bankrupt({**then, "events": [("2017-07-01", "8-K", "1.03"), ("2015-06-30", "8-K", "1.03")]}, day))
        self.assertIsNone(distress({**then, "ratings": {day: {"equity": -1, "period_end": "2015-03-31"}}}, day))

    def test_float_known_on_the_day(self):
        rows = [("2013-02-20", 4e8), ("2014-02-20", 5e8), ("2015-02-20", 5e11)]
        self.assertTrue(large_enough(rows, "2014-06-30"))
        self.assertFalse(large_enough(rows, "2015-06-30"))  # filed in thousands by mistake
        self.assertFalse(large_enough(rows, "2012-06-30"))

    def test_measures(self):
        self.assertEqual(chance_lower([1, 2], [3, 4]), 1)
        self.assertEqual(chance_lower([3], [3]), 0.5)
        self.assertAlmostEqual(rank_correlation([1, 2, 3], [10, 20, 40]), 1)
        self.assertEqual(out_of_order([1, 3, 2, 4], True), 1)


class WebsiteFile(unittest.TestCase):
    RANKED = {"valid": ("61.3", "0.0431537"), "not reported": ("", "")}

    def row(self, cik, ticker, kind="standard", letter="B"):
        blank = dict.fromkeys(("missing_factors", "letter_range", "previous_letter", "letter_on_normal_margins", "balance_sheet_reasons"), "")
        return {**blank, "cik": cik, "ticker": ticker, "kind": kind, "filed": "2026-11-03", "period_end": "2026-09-26", "letter": letter, "status": SUFFICIENT, "place": "62.0", "score": "57.1", "coverage": "96.0",
                "industry": "Chips", "warnings": "LETTER_FRAGILE FIGURES_NOT_EXTRACTED", "letters_other_methods": "C to B", "balance_sheet_check": "No flag", **{f.lower(): "50.0" for f in FACTORS}}

    def rankings(self, cik, status="valid"):
        place, value = self.RANKED[status]
        return [{"cik": cik, "ratio": n, "status": status, "place": place, "value": value, "compared_with": "Chips", "valid_values": "40"} for f in RATIOS["standard"].values() for n in f]

    def test_no_value_that_uses_a_price(self):
        ratios = pack([self.row("1", "AB")], self.rankings("1"), {})["companies"]["1"]["ratios"]
        self.assertEqual(ratios[0], [61, None, 0, 40])
        self.assertEqual(ratios[4], [61, 0.04315, 0, 40])

    def test_only_normal_companies_get_a_letter(self):
        found = pack([self.row("1", "AB"), self.row("2", "CD", kind="bank"), self.row("3", "EF", kind="reit")], self.rankings("1", "not reported"), {1: ["AB", "AB-A"]})
        self.assertEqual([c.get("letter") for c in found["companies"].values()], ["B", None, None])
        self.assertEqual(found["symbols"], {"AB": "1", "AB-A": "1", "CD": "2", "EF": "3"})
        self.assertEqual(found["companies"]["1"]["warnings"], ["LETTER_FRAGILE"])
        with_group = pack([self.row("2", "CD", kind="bank")], [], {}, None, {"2": {"group": "top", "parts": {"Growth": 80}}})["companies"]["2"]
        self.assertEqual((with_group["group"], "letter" in with_group), ("top", False))

    def test_plain_figures(self):
        row = lambda figure, years, value, status="read": {"cik": "1", "figure": figure, "years_ago": years, "value": value, "status": status}
        figures = [row("shares", "0", "189091968"), row("sales", "0", "1863207000"), row("sales", "2", "5"), row("debt", "0", "0"), row("net_income", "0", "", "missing"),
                   row("cash", "0", "548863000"), row("short_term_investments", "0", "323713000"), row("acquisitions", "0", "100"), row("assets", "1", "2000")]
        quarters = [{"cik": "1", "figure": "sales", "quarters_ago": q, "value": v} for q, v in (("0", "540189000"), ("1", "9"), ("4", "268027000"))]
        found = plain_figures(figures, quarters)
        self.assertEqual(found, {"1": [189092000, 1863210000, None, None, 872576000, 0, 540189000, 268027000, None]})
        others = plain_figures([row("shares", "0", "100"), row("net_income", "0", "30"), row("whole_net_income", "0", "100")], [])
        self.assertEqual(others["1"][:4], [None, None, None, 30])
        self.assertEqual(pack([self.row("1", "AB")], self.rankings("1"), {}, found)["companies"]["1"]["main"], "AB")


class Update(unittest.TestCase):
    def file(self, letters, filed="2026-11-03", **other):
        made = {k: {"kind": "standard", "filed": filed, "letter": l, "factors": [50, 50, 50, 50, "EDCBA".index(l) * 25]} for k, l in letters.items()}
        return {"as_of": "2026-12-22", "factors": list(FACTORS), "symbols": {f"T{k}": k for k in [*letters, *other]}, "companies": {**made, **other}}

    def test_quiet_update_is_used(self):
        old, new = self.file({"1": "A", "2": "C", "3": "C"}), self.file({"1": "B", "2": "C", "3": "C"}, "2027-02-10")
        found = changes(old, new)
        self.assertEqual(problems(found, 1.0, {"read": 3}), [])
        self.assertEqual((found["steps"], found["same_report"]), ({"1": -1}, set()))

    def test_odd_updates_are_stopped(self):
        old = self.file({str(i): "C" for i in range(100)})
        jumped = changes(old, self.file({str(i): "A" if i < 3 else "C" for i in range(100)}))
        self.assertEqual(problems(jumped, 1.0, {"read": 100}), ["3 letters moved by two or more without a new report."])
        fewer = changes(old, self.file({str(i): "C" for i in range(90)}))
        self.assertEqual(len(problems(fewer, 0.9, {"read": 90, "failed": 10})), 4)

    def test_report_names_the_companies(self):
        old = self.file({"1": "A", "2": "C", "3": "C"})
        new = self.file({"1": "C", "2": "C", "4": "B"}, "2027-02-10", **{"3": {"kind": "standard", "missing": ["Growth"]}})
        text = report(old, new, changes(old, new), [])
        self.assertIn("| T1 | A to C | quality -50 places | 2027-02-10 |", text)
        self.assertIn("T3 (missing growth)", text)
        self.assertIn("New letters (1): T4 B", text)

    def test_which_companies_are_read(self):
        def facts(assets, shares, end="2025-12-31"):  # the bulk file may be behind
            row = lambda value: {"units": {"x": [{"form": "10-Q", "end": end, "filed": "2026-11-03", "val": value}]}}
            return {"us-gaap": {"Assets": row(assets)}, "dei": {"EntityCommonStockSharesOutstanding": row(shares)}}
        day, last = "2026-12-22", "2026-09-30"
        self.assertTrue(worth_reading(facts(5e8, 1e8), last, 10, day))
        self.assertFalse(worth_reading(facts(5e8, 1e7), last, 10, day))
        self.assertTrue(worth_reading(facts(2e9, 1e7), last, 10, day))
        self.assertTrue(worth_reading(facts(5e8, 1e7), last, None, day))
        self.assertFalse(worth_reading(facts(2e9, 1e8), "2026-03-31", 10, day))
        self.assertFalse(worth_reading(facts(2e9, 1e8), None, 10, day))
        self.assertFalse(worth_reading({}, last, 10, day))


class PastCases(unittest.TestCase):
    """rating.history: only what was public on the day, and how each company ended."""

    until = date(2026, 12, 25).toordinal()

    def ends(self, *events, reported="2017-05-01", listed=False, last_case="2017-06-30"):
        day = lambda text: date.fromisoformat(text).toordinal()
        return endings(events, day(reported), self.until, listed, day(last_case))

    def test_bought(self):
        done = [("2017-04-03", "25-NSE", ""), ("2017-04-06", "8-K", "2.01,3.01,5.01")]
        self.assertEqual(self.ends(*done, reported="2017-02-20"), [("bought", "2017-04-03")])
        # still reports because of its bonds
        self.assertEqual(self.ends(*done, reported="2024-02-20", last_case="2016-06-30"), [("bought", "2017-04-03")])
        # approved by a vote, the notice itself names no change of control
        self.assertEqual(self.ends(("2017-01-10", "DEFM14A", ""), ("2017-04-03", "25-NSE", ""), reported="2017-02-20"), [("bought", "2017-04-03")])

    def test_a_listed_company_has_not_ended(self):
        self.assertEqual(self.ends(("2026-08-03", "25-NSE", ""), reported="2026-07-30", listed=True, last_case="2025-06-30"), [])  # one bond of many
        self.assertEqual(self.ends(("2026-10-05", "8-K", "2.01,3.01"), ("2026-10-05", "25-NSE", ""), reported="2026-09-01", listed=True, last_case="2025-06-30"), [])
        merged = [("2021-12-13", "8-K", "2.01,3.01,5.01"), ("2021-12-13", "25-NSE", "")]
        self.assertEqual(self.ends(*merged, reported="2026-11-05", listed=True, last_case="2025-06-30"), [])
        self.assertEqual(self.ends(*merged, reported="2026-11-05", last_case="2024-06-30"), [])

    def test_bankrupt_then_gone(self):
        found = self.ends(("2017-06-20", "8-K", "1.03"), ("2017-07-01", "8-K", "1.03,9.01"), ("2017-08-20", "25-NSE", ""), reported="2017-05-09")
        self.assertEqual(found, [("bankrupt", "2017-06-20"), ("left", "2017-08-20")])
        self.assertEqual(self.ends(("2016-01-04", "8-K", "1.03"), ("2020-01-04", "8-K", "1.03"), reported="2026-11-01"), [("bankrupt", "2016-01-04"), ("bankrupt", "2020-01-04")])

    def test_silent(self):
        self.assertEqual(self.ends(), [("silent", "2017-05-01")])
        self.assertEqual(self.ends(reported="2026-11-01"), [])

    def test_prices_after_the_day_do_not_count(self):
        days = list(range(1000, 1400))
        prices = {"days": days, "close": [100 + n % 3 for n in range(400)], "full": [100 + n % 3 for n in range(400)], "splits": []}
        before = price_facts(prices, 1300)
        prices["full"] = prices["full"][:301] + [900] * 99
        self.assertEqual(price_facts(prices, 1300), before)
        self.assertIsNone(price_facts(prices, 1200))  # less than a year of prices
        self.assertIsNone(price_facts(prices, 1450))  # not traded any more

    def test_market_value_as_it_was(self):
        day = date(2020, 6, 30).toordinal()
        # Yahoo shows 25 today for a price of 100 then, after a 4-for-1 split in August; a later report must not be used
        prices = {"days": [day], "close": [25], "full": [25], "splits": [(day + 60, 4)]}
        counts = [("2020-05-01", "2020-03-31", -90, 1e6), ("2020-07-30", "2020-06-30", -90, 9e6)]
        self.assertEqual(market_value(counts, prices, day), 100e6)
        prices["splits"].append((day - 30, 2))  # split after the count was filed
        self.assertEqual(market_value(counts, prices, day), 200e6)

    def test_name_of_that_time(self):
        one = {"name": "Old Winddown", "former": [["BED BATH", "2000-01-01", "2023-09-20"], ["FIRST", "1992-01-01", "1999-01-01"]]}
        self.assertEqual(names(one, ["2012-06-30"]), [["BED BATH", "2023-09-20"], ["Old Winddown", None]])

    def test_move_over_a_year(self):
        prices = {"days": [100, 101, 465], "close": [10, 20, 15]}
        self.assertEqual(moved(prices, 103, 466), -0.25)
        self.assertIsNone(moved(prices, 103, 480))  # stopped trading before the end
        self.assertIsNone(moved(prices, 99, 466))
        self.assertEqual([band(m) for m in (-0.95, 0, 0.049, 5)], [0, MOVES.index(0) + 1, MOVES.index(0) + 1, len(MOVES)])

    def test_names_from_the_sec_files(self):
        same = lambda a, b: gone.same(gone.words(a), gone.words(b), len(b) >= gone.WIDTH)
        self.assertTrue(same("Rouse Properties, Inc.", "ROUSE PPTYS INC COM (DE)"))
        self.assertTrue(same("WHOLE FOODS MARKET INC", "WHOLE FOODS MKT INC"))
        self.assertTrue(same("FAIRCHILD SEMICONDUCTOR INTERNATIONAL INC", "FAIRCHILD SEMICONDUCTOR INTL I"))
        self.assertFalse(same("POWERWAVE TECHNOLOGIES INC", "POWER TECHNOLOGY INC"))
        self.assertFalse(same("NEWPORT CORP", "NEWPARK RESOURCES INC"))

    def test_split_in_prices_of_a_gone_company(self):
        found = {"123456101": ([10, 11, 12, 13], [40.0, 42.0, 21.0, 22.0], {"ACME ROCKETS INC": [10, 13]}, {"ACME": 4})}
        counts = [("0001-01-05", "0001-01-04", -90, 100.0), ("0001-01-20", "0001-01-18", -90, 200.0)]
        one = gone.prices(found, gone.index(found), [["Acme Rockets, Inc.", None]], counts, list(range(1, 30)))
        self.assertEqual((one["days"], one["close"], one["splits"]), ([9, 10, 11, 12], [20.0, 21.0, 21.0, 22.0], [(11, 2)]))
        one = gone.prices(found, gone.index(found), [["Acme Rockets, Inc.", None]], counts[:1] + [("0001-01-20", "0001-01-18", -90, 100.0)], list(range(1, 30)))
        self.assertEqual(one["splits"], [])  # the price halved, the share count did not change

    def test_result_of_a_company_that_went(self):
        one = {"days": [100, 200, 210], "close": [10.0, 14.0, 15.0], "part": [0, 0, 0]}
        self.assertEqual(gone.result(one, 100, 465, ("bought", 212)), (0.5, 100, 210))
        self.assertIsNone(gone.result(one, 100, 465))  # it did not end, so a price is missing
        one = {"days": [100, 200, 460], "close": [10.0, 1.0, 30.0], "part": [0, 0, 1]}
        self.assertEqual(gone.result(one, 100, 465, ("bankrupt", 205))[0], -0.9)  # not the new shares

    def test_limits_make_tenths(self):
        cuts = limits(range(200))
        self.assertEqual(cuts, list(range(20, 200, 20)))


if __name__ == "__main__":
    unittest.main()
