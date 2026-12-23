"""Past statements in bulk, for testing: the SEC's quarterly Financial Statement Data Sets.

They hold the printed statements of every filing, also of companies that failed or were bought since, so a rating of
2012 can be worked out as it would have been then without reading a million pages. Amounts carry no share classes, and days
are rounded to the end of a month.
https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets
"""
import datetime as dt
import io
import pickle
import zipfile
from multiprocessing import Pool
from pathlib import Path

from .facts import FORMS
from .instance import Tagged
from .sec import Store, get
from .statements import Line, kind_of

SETS = "https://www.sec.gov/files/dera/data/financial-statement-data-sets"
STATEMENTS = {"BS", "IS", "CI", "CF"}


def _iso(text):
    return f"{text[:4]}-{text[4:6]}-{text[6:8]}"


def _table(archive, name):
    with archive.open(name) as raw:
        file = io.TextIOWrapper(raw, "utf8", "replace", newline="\n")
        header = file.readline().rstrip("\n").split("\t")
        for line in file:
            yield dict(zip(header, line.rstrip("\n").split("\t")))


def filings_in(path):
    """[(company, filed, period, form, accession, industry code)] of the annual and quarterly reports of one quarter."""
    with zipfile.ZipFile(path) as archive:
        return [
            (int(cik), _iso(r["filed"]), _iso(r["period"]), r["form"], r["adsh"], r["sic"])
            for r in _table(archive, "sub.txt") if r["form"] in FORMS and r["period"]
            for cik in [r["cik"], *filter(None, r["aciks"].split())]
        ]


def extract(path, wanted):
    """{accession: [(statement, page, line, tag, text, turned sign, {(day, quarters): amount}, unit)]} of the wanted filings."""
    lines, amounts = {}, {}
    with zipfile.ZipFile(path) as archive:
        for r in _table(archive, "pre.txt"):
            if r["adsh"] in wanted and r["stmt"] in STATEMENTS and r["inpth"] != "1":
                own = r["version"] == r["adsh"]
                lines.setdefault(r["adsh"], []).append((r["stmt"], int(r["report"]), int(r["line"]), ("own_" if own else "us-gaap_") + r["tag"], r["plabel"], r["negating"] == "1"))
        used = {(a, l[3].split("_", 1)[1]) for a, ls in lines.items() for l in ls}
        for r in _table(archive, "num.txt"):
            key = (r["adsh"], r["tag"])
            if key in used and not r["segments"] and not r["coreg"] and r["value"]:
                amounts.setdefault(key, {})[(r["ddate"], int(r["qtrs"]))] = (float(r["value"]), r["uom"])
    return {a: [(*l, amounts.get((a, l[3].split("_", 1)[1]), {})) for l in sorted(ls, key=lambda l: l[1:3])] for a, ls in lines.items()}


def _pages(rows):
    """{kind: (page name, lines)} the way statements.read_statements gives them."""
    pages, found = {}, {}
    for row in rows:
        pages.setdefault(row[1], []).append(row)
    for number, lines in sorted(pages.items()):
        balance = lines[0][0] == "BS"
        periods = {}
        for *_, amounts in lines:
            for day, quarters in amounts:
                if (quarters == 0) == balance:
                    periods[(day, quarters)] = periods.get((day, quarters), 0) + 1
        often = [p for p, n in periods.items() if n >= 0.5 * max(periods.values())]
        if not often:
            continue
        newest = max(p[0] for p in often)
        quarters = min(q for d, q in often if d == newest)
        shown = []
        for _, _, _, tag, text, turned, amounts in lines:
            value = amounts.get((newest, quarters), (None,))[0]
            shown.append(Line(text, tag, None if value is None else -value if turned else value))
        kind = kind_of(shown)
        if kind and kind not in found:
            found[kind] = (f"R{number}.htm", shown)
    return found


class Archive(Store):
    """A Store that answers from the data sets and never from the network. `folder` holds the bulk files, `saved` the output of `save`."""

    period_slack = 16  # periods are rounded to the end of a month

    def __init__(self, folder, saved):
        super().__init__(folder)
        self.saved = Path(saved)
        with open(self.saved / "index.pkl", "rb") as file:
            self.index = pickle.load(file)  # company: [(filed, period, form, accession, industry code, quarter)]
        self._statements = (None, {})
        self._facts = (None, None)

    def __getstate__(self):
        return {**super().__getstate__(), "saved": self.saved, "index": self.index, "_statements": (None, {}), "_facts": (None, None)}

    def company_facts(self, cik):  # the same company is read for many days in a row
        if self._facts[0] != cik:
            self._facts = (cik, super().company_facts(cik))
        return self._facts[1]

    def filings(self, cik, as_of, forms=FORMS):
        return sorted(((f, p, form, a, a) for f, p, form, a, *_ in self.index.get(cik, []) if form in forms and f <= as_of), reverse=True)

    def industry_code(self, cik, as_of):
        codes = [(f, sic) for f, _, _, _, sic, _ in self.index.get(cik, []) if f <= as_of and sic]
        return max(codes)[1] if codes else ""

    def _rows(self, cik, accession):
        if self._statements[0] != cik:
            path = self.saved / f"{cik}.pkl"
            self._statements = (cik, pickle.loads(path.read_bytes()) if path.exists() else {})
        return self._statements[1].get(accession, [])

    def saved_statements(self, cik, accession):
        return _pages(self._rows(cik, accession))

    def saved_tags(self, cik, accession):
        found = []
        for *_, tag, _, _, amounts in self._rows(cik, accession):
            family, label = tag.split("_", 1)
            for (day, quarters), (value, unit) in amounts.items():
                last = dt.date.fromisoformat(_iso(day))
                first = (last - dt.timedelta(days=round(91.3 * quarters) - 1)).isoformat() if quarters else None
                found.append(Tagged(family, label, unit, first, last.isoformat(), value, ()))
        return found

    def page(self, cik, accession, name):
        return None


def download(folder, first, last):
    """The quarters from `first` to `last`, given as (2011, 3); about 80 MB each."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    found = []
    for year, quarter in [(y, q) for y in range(first[0], last[0] + 1) for q in (1, 2, 3, 4) if first <= (y, q) <= last]:
        path = folder / f"{year}q{quarter}.zip"
        if not path.exists():
            path.write_bytes(get(f"{SETS}/{path.name}") or b"")
        found.append(path)
    return found


def _extract(job):
    return extract(*job)


def save(quarters, folder, days, companies, workers=4):
    """Writes the newest report and the last annual one that each company had on each day, one file per company.

    `companies` gives the SEC numbers wanted for a day."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    index = {}
    for path in quarters:
        for cik, filed, period, form, accession, sic in filings_in(path):
            index.setdefault(cik, []).append((filed, period, form, accession, sic, Path(path).name))
    (folder / "index.pkl").write_bytes(pickle.dumps(index))
    wanted, owners, saved = {}, {}, {}
    for day in days:
        oldest = str(int(day[:4]) - 2)
        for cik in companies[day]:
            known = sorted((r for r in index.get(cik, []) if oldest < r[0] <= day), reverse=True)
            for row in known[:1] + [r for r in known if r[2] == "10-K"][:1]:
                wanted.setdefault(row[5], set()).add(row[3])
                owners.setdefault(row[3], set()).add(cik)
    with Pool(workers) as pool:
        for rows in pool.imap_unordered(_extract, [(p, wanted[Path(p).name]) for p in quarters if Path(p).name in wanted]):
            for accession, lines in rows.items():
                for cik in owners[accession]:
                    saved.setdefault(cik, {})[accession] = lines
    for cik, reports in saved.items():
        (folder / f"{cik}.pkl").write_bytes(pickle.dumps(reports))
    return len(saved)
