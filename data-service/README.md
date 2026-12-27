# Company data service and rating

`filings` reads company figures from SEC filings and shows, for every number, which filing it came from. `rating` turns them into letters from A to E and is described in [rating/README.md](rating/README.md). The Charts page shows the letters.

It needs Python 3.11 or newer and nothing else.

## Run it

```sh
export SEC_CONTACT=you@example.com    # the SEC asks automated readers for a contact; it is only sent to sec.gov
cd data-service
python3 -m filings refresh            # the SEC's bulk files, about 3 GB
python3 -m filings market             # prices and share splits
python3 -m filings pages              # the statement pages, 8 a second (the SEC allows 10)
python3 -m filings build --as-of 2026-12-22
python3 -m unittest discover -s tests
```

`--only AAPL MSFT` reads a few companies, `--only @tickers.txt` a list with one ticker per line. `--store` and `--out` choose the folders. Downloads are kept, so nothing is asked for twice and a stopped run goes on where it was. `--as-of` uses only filings of that day or earlier, so the same command shows what was known on an older day (prices are always the latest).

To make the ratings on the website again, use `python3 -m rating.update`, which does all of this and more, see [rating/README.md](rating/README.md).

## What it writes

| File | One row per | What |
| --- | --- | --- |
| `companies.csv` | company | Kind, newest period, filing used, statement pages found, filings added that the bulk file lacks, and any problem |
| `figures.csv.gz` | figure and year | Value, and whether it was read, estimated or is missing |
| `figure_facts.csv.gz` | amount in a filing | The filed amounts behind each figure: label, period, accession number, and how often it counts (`times`, for example 1 for a full year and -1 for the part of last year taken off) |
| `quarters.csv.gz` | figure and quarter | Single quarters, for the diagnostics next to a rating |
| `ratios.csv.gz` | ratio | Value, reason when it is empty, and the figures it used |
| `debt_check.csv` | company | Debt from the labels next to debt on the printed balance sheet |

To trace a ratio: its `uses` names the figures, `figure_facts` lists the filed amounts for each, and the accession number finds the filing on sec.gov. The exception is debt taken from the printed balance sheet: its `note` names the filing, page and lines instead.

## How figures are read

- **Point in time.** Only 10-K and 10-Q reports filed by the chosen day count, and a later report replaces an earlier one (`facts.py`).
- **Twelve months** are the last year plus this year so far, minus the same part of last year, or four quarters.
- **Missing filings.** The bulk file skips some reports, mostly of companies that file together. Those are read from the filing itself (`instance.py`).
- **Debt** (`debt.py`). Every liability line on the printed balance sheet is read. Only if the lines add up to total liabilities within 1% may the page confirm the labels, replace them, or say there is no debt. Otherwise debt stays unknown. Unknown never becomes zero.
- **Makers with a lending arm** (`lenders.py`). Ford, GM, Caterpillar and PACCAR tag their own debt apart from the lending arm. Deere does not, so its debt stays unknown. Profit and assets still include the lending arm, so ratios that mix them with debt are left empty.
- **Printed lines decide** (`printed.py`). Capital spending, depreciation, interest, cost of sales, cash and loan losses come from the lines the company prints, including labels it invented itself. Amortization and depreciation printed on lines of their own are added to depreciation, but not the wear of goods rented out until sold, rent, or debt costs.
- **Sold businesses** (`restated.py`). After a sale or split-off, later reports show last year again without that business. If the last annual report still has it, a 12-month sum would mix the two, so it is left empty. Growth over three years is left empty when sales in between were later shown more than 5% differently.
- **Bank capital** (`banks.py`). The common equity tier 1 ratio comes from the capital table in the filing. It is always that of the listed company, never of the bank it owns, and the lower one when two methods are shown. It stays empty when the table does not say whose ratio it is.
- **Changed labels** (`facts.py`). Companies change labels between reports. Two labels count as one line only when they agree on the earlier periods both cover.
- **Wrong periods** (`facts.py`). Some reports give an amount for the wrong period. When an annual report has the same amounts for the last quarter as for the year, and one is larger than the nine months before, they count for the year (L3Harris 2025). When a later report gives the first quarter's amounts as last year's, in at least two lines, the annual report's stay (Comfort Systems 2025). Among 498 large companies this changed the yearly sales of these two and of NiSource.
- **Estimates are marked.** Interest after interest income, interest paid in cash, a share count before dilution, and profit before tax worked out from net income have the status `estimated`.
- **Cost of sales** is left empty when the company says depreciation is not in it, labels only a part of the business that way, puts the label on its total expenses, or gives it only in a note.
- **Lending funds** have no industry code at the SEC. They count as other financial companies and are not rated.
- **Past years** (`archive.py`) can be read from the SEC's quarterly statement data sets instead of the pages. For 120 companies both ways gave the same value in 1,489 of 1,499 ratios; in 8 only the pages had one, mostly the bank capital ratio, and in 2 they differed.
- **Net income and equity** leave out the share of outside owners in subsidiaries. Earnings / price adds it back when the market value counts those owners' shares.
- **Finance leases** count as debt only when the company reports them together with debt.
- **Shares** (`shares.py`) are the count on the cover of the newest report, with share classes added up, restated for later splits (`market.py`). Depositary shares are turned into listed shares with the ratio on the cover.

## Why a ratio is empty

`not reported`: the company uses no label for a figure it needs and prints nothing that looks like it. `not extracted`: it seems to report the figure, but we could not read it for this period, so the gap is ours. `reported on another basis`: cost of sales is only given before depreciation, or the year still holds a business that was sold since. `insufficient history`: the company is too young. `ratio has no meaning`: for example a margin on almost no sales, or growth across a large takeover. `not applicable: no debt`. `lending business mixed in`. `held for checking`: the value is outside the believable range.

## How it was checked

Claude read the printed statements without seeing the result, then compared. The run covered 2,544 companies as of 2026-12-22. The list behind it lacked about 275 listed companies, among them McDonald's and most large utilities, because joint filers had been left out. They were added on 2026-12-23, and the figures behind the 47 new letters of normal companies were looked up again in the filed reports.

Known limit: sales is the largest amount filed as revenue, so that a part is never taken for the whole. For about 16 of 1,500 companies, more than half of them utilities and energy producers, that is higher than another total they filed (PPL 1.4%, Talen 29%), for example before rate adjustments or hedges. Not every case was read.

| Check | Right |
| --- | --- |
| 200 figures, 10 for each of 20 | 192 (96%) |
| 60 new share counts, depreciation and interest figures | 55 or 56 |
| 100 new figures, other companies | 96 |
| 100 new figures, other companies, after the last large fixes | 96 of the 97 that could be checked (99%) |
| 250 reasons for empty ratios | 231 |

Then a second reader, written separately, looked up every filed amount behind every figure of 600 more companies on the pages of its own filing, and searched the pages for lines that had been left out. Claude read every case that did not match. The causes found in the first 300 were fixed before the other 300 were checked:

| Figure, second group of 300 | Right |
| --- | --- |
| Assets, current assets and liabilities, equity, goodwill, net income, operating cash flow | no error found |
| Sales, operating income, profit before tax, income tax | amounts right, but see sold businesses below |
| Interest, capital spending | 99% |
| Depreciation | 98.6%, then 99 of 100 in a further group |
| Cost of sales | 5 of about 145 wrong (97%), all the cost of one business of several |
| Debt, both groups | 572 of 575 |
| Share count, both groups | 599 of 600 |
| Bank capital ratio, 60 banks | 53 of the 55 visible on the page |

**Sold businesses.** Looking up amounts can't find a sum that mixes two versions of a company. A comparison of every version of each period did. In the second group 8 of 280 sales figures and 8 of 216 operating income figures were affected, among them Honeywell's; across all companies about 1% of sales. They are now empty.

The causes of all errors in the table were fixed afterwards. Two things were then checked again on companies not used before:

- **Cost of sales:** 124 of 128 right (97%). Claude then read all 293 companies whose ratios depend on this line and fixed the 22 or so others that gave the cost of only a part. The rate on filings still to come has not been measured.
- **Reasons for empty ratios:** 93 of 100 right. The causes of the 7 were fixed.

## Limits

- Prices come from Yahoo and stay in the store folder. Don't publish them.
- Only US accounting rules are read. Foreign companies that file 20-F or 40-F are not read.
- The Federal Reserve's reports on bank holding companies can't be read by a program, so the capital ratio comes from the SEC filing. 23 of 216 banks have none we could read or none reported.
- A restated year can't be seen when the company also changed the label, or when a report shows the change only in a separate filing (8-K).
- For a few companies with two share classes the count includes shares that options and stock awards would add, usually less than 5%.
- Companies that were delisted are not in the SEC's list of tickers.
