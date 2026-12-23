"""Everything that talks to sec.gov or opens a file downloaded from it."""
import json
import os
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

BULK = {
    "companyfacts.zip": "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip",
    "submissions.zip": "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip",
    "company_tickers_exchange.json": "https://www.sec.gov/files/company_tickers_exchange.json",
}
ARCHIVE = "https://www.sec.gov/Archives/edgar/data"
# A company that moved to a new SEC number: new number -> old number. The old filings are its history.
FORMER_NUMBER = {2115436: 34088}  # ExxonMobil
SPACING = 0.125  # seconds between requests; the SEC allows ten a second

_lock = threading.Lock()
_last = [0.0]


def contact():
    """The SEC asks automated readers to name a contact. It is only ever sent to sec.gov."""
    value = os.environ.get("SEC_CONTACT")
    if not value:
        raise SystemExit("Set SEC_CONTACT to an email address first. It is only sent to sec.gov.")
    return value


def get(url, tries=3):
    """The bytes at a sec.gov address, or None when the page does not exist."""
    if not url.startswith("https://www.sec.gov/"):
        raise ValueError(f"Not an SEC address: {url}")
    error = None
    for attempt in range(tries):
        with _lock:
            wait = _last[0] + SPACING - time.time()
            if wait > 0:
                time.sleep(wait)
            _last[0] = time.time()
        try:
            request = urllib.request.Request(url, headers={"User-Agent": contact()})
            return urllib.request.urlopen(request, timeout=60).read()
        except urllib.error.HTTPError as problem:
            if problem.code == 404:
                return None
            error = problem
        except OSError as problem:
            error = problem
        time.sleep(1 + 3 * attempt)
    raise ConnectionError(f"{url}: {error}")


class Store:
    """Bulk files and single filing pages, kept on disk so nothing is asked for twice."""

    def __init__(self, folder):
        self.folder = Path(folder)
        self.pages = self.folder / "pages"
        self.pages.mkdir(parents=True, exist_ok=True)
        self._zips = {}
        self._newest = (None, None)

    def __getstate__(self):  # open zip files can't be shared between processes
        return {"folder": self.folder, "pages": self.pages, "_zips": {}, "_newest": (None, None)}

    def refresh(self):
        """Download today's bulk files (about 3 GB)."""
        for name, url in BULK.items():
            request = urllib.request.Request(url, headers={"User-Agent": contact()})
            partial = self.folder / (name + ".part")
            with urllib.request.urlopen(request, timeout=300) as source, open(partial, "wb") as target:
                while block := source.read(1 << 20):
                    target.write(block)
            partial.rename(self.folder / name)

    def _member(self, archive, cik):
        if archive not in self._zips:
            self._zips[archive] = zipfile.ZipFile(self.folder / archive)
        try:
            return json.loads(self._zips[archive].read(f"CIK{cik:010d}.json"))
        except KeyError:
            return None

    def listed(self):
        return json.loads((self.folder / "company_tickers_exchange.json").read_text())

    def company_facts(self, cik):
        """All tagged figures of a company, with the history filed under a former number added."""
        found = self._member("companyfacts.zip", cik)
        former = self._member("companyfacts.zip", FORMER_NUMBER[cik]) if cik in FORMER_NUMBER else None
        if not found or not former:
            return found or former
        for family, labels in former["facts"].items():
            for label, item in labels.items():
                units = found["facts"].setdefault(family, {}).setdefault(label, {"units": {}})["units"]
                for unit, rows in item["units"].items():
                    units.setdefault(unit, []).extend(rows)
        return found

    def submissions(self, cik):
        kept = self._newest  # asked for several times in a row
        if kept[0] != cik:
            kept = self._newest = (cik, self._member("submissions.zip", cik))
        return kept[1]

    def filings(self, cik, as_of, forms=("10-K", "10-Q")):
        """Reports filed on or before a day, newest first: (filed, period end, form, accession number, main document)."""
        found = self.submissions(cik)
        if not found:
            return []
        recent = found["filings"]["recent"]
        rows = zip(recent["filingDate"], recent["reportDate"], recent["form"], recent["accessionNumber"], recent["primaryDocument"])
        return sorted((row for row in rows if row[2] in forms and row[0] <= as_of), reverse=True)

    period_slack = 7  # days between a period's real end and the SEC's own date for it

    def saved_statements(self, cik, accession):
        """Statements that need no page, see archive.py."""
        return None

    def industry_code(self, cik, as_of):
        """The code in force on a day; the bulk file only has today's, which `submissions` gives."""
        return None

    def saved_tags(self, cik, accession):
        return None

    def page(self, cik, accession, name):
        """One file of one filing, or None when it does not exist."""
        path = self.pages / f"{accession}_{name}"
        if not path.exists():
            body = get(f"{ARCHIVE}/{cik}/{accession.replace('-', '')}/{name}")
            path.write_bytes(body or b"")
        body = path.read_bytes()
        return body.decode("utf8", "ignore") if body else None
