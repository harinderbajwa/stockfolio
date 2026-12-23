"""Which companies are read, and what kind each one is."""
import re

EXCHANGES = ("NYSE", "Nasdaq", "CBOE", "TXSE")
# Listed for their bonds only; the shares belong to a parent company. The ticker does not show it.
BONDS_ONLY = {7323: "Entergy Arkansas", 71508: "Entergy New Orleans", 41091: "Georgia Power Co", 66901: "Entergy Mississippi", 1348952: "Entergy Louisiana"}
PREFERRED = re.compile(r"-P[A-Z]?$")
BIOTECH = (2833, 2834, 2835, 2836, 8731)


def common_tickers(listed):
    """{SEC number: (ticker, exchange, name)}: the first common-stock ticker of every company on a US exchange.

    A company whose only tickers are preferred shares is left out: its common stock can't be bought."""
    found = {}
    for cik, name, ticker, exchange in listed["data"]:
        if exchange in EXCHANGES and cik not in found and cik not in BONDS_ONLY and not PREFERRED.search(ticker):
            found[cik] = (ticker, exchange, name)
    return found


def kind(sic, company):
    """bank, reit, insurer, otherfin (other financial companies and listed lending funds), earlybio (drug developer without profits yet) or standard."""
    sic = int(sic or 0)
    if not sic:  # the SEC gives investment funds that lend to companies no industry code
        return "otherfin"
    if 6020 <= sic <= 6036 or sic == 6712:
        return "bank"
    if sic == 6798:
        return "reit"
    if 6300 <= sic <= 6399:
        return "insurer"
    if 6100 <= sic <= 6299 or 6700 <= sic <= 6799:
        return "otherfin"
    if sic in BIOTECH:
        def loses(years_ago):
            figure = company.flow("operating_income", years_ago) or company.flow("pretax_income", years_ago)
            return bool(figure) and figure.value < 0
        sales = company.flow("sales")
        if loses(1) and loses(2) or loses(0) and not (sales and sales.value > 1e9):
            return "earlybio"
    return "standard"
