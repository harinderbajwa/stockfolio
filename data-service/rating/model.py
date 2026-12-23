"""What the rating is made of. Changing a number here changes the rating, so raise VERSION with it."""
VERSION = "0.1"

FACTORS = {"Valuation": 25, "Growth": 25, "Profitability": 18.75, "Strength": 18.75, "Quality": 12.5}
CORE = ("Valuation", "Profitability", "Strength")  # without one of these there is no letter

RATIOS = {
    "standard": {
        "Valuation": ("earnings / price", "free cash flow / price", "EBITDA / enterprise value", "sales / enterprise value"),
        "Growth": ("sales growth, 1 year", "sales growth a year, 3 years", "operating profit growth, 1 year, to assets", "earnings per share growth, 3 years, to assets"),
        "Profitability": ("return on invested capital", "operating margin", "gross profit / assets", "return on assets"),
        "Strength": ("debt / assets", "interest coverage", "net debt / EBITDA", "current ratio", "cash flow / debt"),
        "Quality": ("profit not backed by cash, to assets", "swing in operating margin", "new shares issued, 1 year", "free cash flow / profit"),
    },
    "bank": {
        "Valuation": ("earnings / price", "tangible book / price"),
        "Growth": ("sales growth, 1 year", "sales growth a year, 3 years", "earnings per share growth, 3 years, to assets"),
        "Profitability": ("return on equity", "return on assets", "cost / income", "net interest income / assets"),
        "Strength": ("CET1 ratio", "tangible equity / assets", "deposits / assets"),
        "Quality": ("loan loss charge / assets", "new shares issued, 1 year"),
    },
    "reit": {
        "Valuation": ("estimated FFO / price", "EBITDA / enterprise value"),
        "Growth": ("sales growth, 1 year", "sales growth a year, 3 years", "estimated FFO per share growth, 1 year, to assets"),
        "Profitability": ("estimated FFO / assets", "operating margin"),
        "Strength": ("debt / assets", "interest coverage", "net debt / EBITDA"),
        "Quality": ("new shares issued, 1 year", "swing in operating margin"),
    },
}
LOWER_IS_BETTER = {
    "cost / income", "debt / assets", "net debt / EBITDA", "profit not backed by cash, to assets", "swing in operating margin",
    "new shares issued, 1 year", "loan loss charge / assets",
}
NO_DEBT = "not applicable: no debt"  # credited once, in debt / assets; the other debt ratios are then left out

ENOUGH_PEERS = 20  # valid values a comparison group needs
BIG_BANK = 5e10  # assets; banks are compared above and below it
SMALLEST_MARKET_VALUE = 3e8
ASSETS_WITHOUT_MARKET_VALUE = 1e9  # keeps large companies in the list when their share count is unread

SUFFICIENT, LIMITED, PARTIAL, NOT_ENOUGH, NOT_RATED = "Sufficient coverage", "Limited (no bank capital ratio)", "Partial", "Not enough data", "Not rated yet"
WITH_LETTER = (SUFFICIENT, LIMITED, PARTIAL)
FULL_COVERAGE, LEAST_COVERAGE = 80, 60  # percent of the weighted ratios
YEARS_OF_HISTORY = 4

LETTERS = "EDCBA"
SHARES = (0.1, 0.3, 0.7, 0.9)  # place among the reference companies where D, C, B and A begin
MIDDLE = 50  # stands in for a missing factor when that lowers the score; an adjustment, not a fact about the company


def registry():
    """The rules as data, saved next to every set of ratings."""
    from filings.ratios import BANK, COMMON, REIT
    limits = {**COMMON, **BANK, **REIT}
    used = sorted({name for factors in RATIOS.values() for names in factors.values() for name in names})
    return {
        "model": "Company Rating, Historical Fundamentals", "version": VERSION,
        "weights": FACTORS, "ratios_by_kind": RATIOS,
        "ratios": {name: {"better": "lower" if name in LOWER_IS_BETTER else "higher", "held_for_checking_outside": limits[name][1:3], "years_of_history": limits[name][3]} for name in used},
        "factor_score": "average percentile of the valid ratios; needs two, and half of those that apply",
        "score": f"the lower of the weighted average without the missing factors and the one with {MIDDLE} in their place",
        "letters": {"places": SHARES, "reference": f"companies of the same kind with {SUFFICIENT!r}; for banks also {LIMITED!r}"},
        "comparison_groups": ["industry and size half", "industry", "sector", "all of the same kind"], "enough_peers": ENOUGH_PEERS,
        "comparison_exceptions": {"Profitability": "starts at industry, because size is a real strength there", "banks": "above or below $50 billion of assets, then all banks", "REITs": "one group"},
        "coverage": {SUFFICIENT: f"all factors, {FULL_COVERAGE}% of the weighted ratios, {YEARS_OF_HISTORY} years of history", PARTIAL: f"the core factors and {LEAST_COVERAGE}%", LIMITED: "a bank that has sufficient coverage but no capital ratio", NOT_ENOUGH: "no letter, score or place is given", NOT_RATED: "insurers, other financial companies, drug developers without profits"},
    }
