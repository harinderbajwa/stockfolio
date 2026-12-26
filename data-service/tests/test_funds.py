import unittest

from funds.read import companies, holdings, short, weights

ONE = """<invstOrSec><name>{name}</name><lei>{lei}</lei><cusip>{cusip}</cusip><identifiers><isin value="{isin}"/></identifiers>
<pctVal>{part}</pctVal><payoffProfile>{side}</payoffProfile><assetCat>{kind}</assetCat><issuerCat>{issuer}</issuerCat></invstOrSec>"""
TSMC, GOOGLE, OTHER = "549300KB6NK5SBD14S87", "5493006MHB84DD0ZWV18", "549300000000000000X1".replace("X", "0")


def row(name, part, lei="N/A", cusip="N/A", isin="", side="Long", kind="EC", issuer="CORP"):
    return ONE.format(**locals())


def report(*rows):
    return f'<edgarSubmission xmlns="http://www.sec.gov/edgar/nport"><repPdDate>2026-09-30</repPdDate>{"".join(rows)}</edgarSubmission>'


class Funds(unittest.TestCase):
    known = {"02079K305": "GOOGL", "02079K107": "GOOG", "874039100": "TSM", "453836108": "INDB", "453838609": "IBCP"}
    numbers = {"GOOGL": 1, "GOOG": 1, "TSM": 2, "INDB": 3, "IBCP": 4, "TSM-X": 2}

    def read(self, *rows):
        day, found = holdings(report(*rows))
        self.assertEqual(day, "2026-09-30")
        return weights(found, companies(found, self.known, self.numbers)), companies(found, self.known, self.numbers)

    def test_only_shares_the_fund_owns(self):
        got, _ = self.read(row("Alphabet Inc", 5, cusip="02079K305"), row("Alphabet Inc", 9, cusip="02079K305", side="Short"),
                           row("Alphabet bond", 9, cusip="02079K305", kind="DBT"), row("A Fund", 9, cusip="02079K305", issuer="RF"))
        self.assertEqual(got, {"stocks": 5, "in": {"GOOGL": 5}})

    def test_share_classes_and_shares_abroad_are_one_company(self):
        got, who = self.read(row("Alphabet Inc", 3, cusip="02079K305"), row("ALPHABET INC", 2, isin="US02079K1079"),
                             row("TSMC ADR", 1, TSMC, "874039100"), row("TSMC", 7, TSMC, "000000000", "TW0002330008"), row("Unknown SA", 4))
        self.assertEqual(got, {"stocks": 17, "in": {"TSM": 8, "GOOGL": 5}})
        self.assertEqual(who["02079K305"], ("GOOGL", "Alphabet", ("GOOG", "GOOGL")))

    def test_a_wrong_legal_number_joins_nobody(self):
        got, _ = self.read(row("Independent Bank Corp", 1, OTHER, "453836108"), row("Independent Bank Corp", 2, OTHER, "453838609"))
        self.assertEqual(got["in"], {"IBCP": 2, "INDB": 1})

    def test_short_names(self):
        for name, wanted in {"Coca-Cola Co/The": "Coca-Cola", "NVIDIA CORP": "Nvidia", "Taiwan Semiconductor Manufacturing Co Ltd": "Taiwan Semiconductor Manufacturing",
                             "BYD Co Ltd": "BYD", "JPMorgan Chase & Co": "JPMorgan Chase", "3M Co": "3M"}.items():
            self.assertEqual(short(name), wanted)


if __name__ == "__main__":
    unittest.main()
