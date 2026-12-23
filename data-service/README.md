# Company data service

Reads company figures from SEC filings and shows, for every number, which filing it came from. It is stage 1 of the company rating. The website does not use it yet.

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

## What it writes

| File | One row per | What |
| --- | --- | --- |
| `companies.csv` | company | Kind, newest period, filing used, statement pages found, filings added that the bulk file lacks, and any problem |
| `figures.csv.gz` | figure and year | Value, and whether it was read, estimated or is missing |
| `figure_facts.csv.gz` | amount in a filing | The filed amounts behind each figure: label, period, accession number, and how often it counts (`times`, for example 1 for a full year and -1 for the part of last year taken off) |
| `ratios.csv.gz` | ratio | Value, reason when it is empty, and the figures it used |
| `debt_check.csv` | company | Debt from the labels next to debt on the printed balance sheet |

To trace a ratio: its `uses` names the figures, `figure_facts` lists the filed amounts for each, and the accession number finds the filing on sec.gov. The exception is debt taken from the printed balance sheet: its `note` names the filing, page and lines instead.

## How figures are read

- **Point in time.** Only 10-K and 10-Q reports filed by the chosen day count, and a later report replaces an earlier one (`facts.py`).
- **Twelve months** are the last year plus this year so far, minus the same part of last year, or four quarters.
- **Missing filings.** The bulk file skips some reports, mostly of companies that file together. Those are read from the filing itself (`instance.py`).
- **Debt** (`debt.py`). Every liability line on the printed balance sheet is read. Only if the lines add up to total liabilities within 1% may the page confirm the labels, replace them, or say there is no debt. Otherwise debt stays unknown. Unknown never becomes zero.
- **Makers with a lending arm** (`lenders.py`). Ford, GM, Caterpillar and PACCAR tag their own debt apart from the lending arm. Deere does not, so its debt stays unknown. Profit and assets still include the lending arm, so ratios that mix them with debt are left empty.
- **Printed lines decide** (`printed.py`). Capital spending, depreciation, interest, cost of sales, cash and loan losses come from the lines the company prints, including labels it invented itself. Amortization and depreciation printed on lines of their own are added to depreciation.
- **Changed labels** (`facts.py`). Companies change labels between reports. Two labels count as one line only when they agree on the earlier periods both cover.
- **Estimates are marked.** Interest after interest income, interest paid in cash, a share count before dilution, and profit before tax worked out from net income have the status `estimated`.
- **Cost of sales** is left empty when the company says depreciation is not in it, or labels only a part of the business that way.
- **Net income and equity** leave out the share of outside owners in subsidiaries. Earnings / price adds it back when the market value counts those owners' shares.
- **Finance leases** count as debt only when the company reports them together with debt.
- **Shares** (`shares.py`) are the count on the cover of the newest report, with share classes added up, restated for later splits (`market.py`). Depositary shares are turned into listed shares with the ratio on the cover.

## Why a ratio is empty

`not reported`: the company uses no label for a figure it needs and prints nothing that looks like it. `not extracted`: it seems to report the figure, but we could not read it for this period, so the gap is ours. `reported on another basis`: cost of sales is only given before depreciation. `insufficient history`: the company is too young. `ratio has no meaning`: for example a margin on almost no sales, or growth across a large takeover. `not applicable: no debt`. `lending business mixed in`. `held for checking`: the value is outside the believable range.

## How it was checked

Claude read the printed statements without seeing the result, then compared. The run covered 2,544 companies as of 2026-12-22.

| Check | Right |
| --- | --- |
| 200 figures, 10 for each of 20 | 192 (96%) |
| 60 new share counts, depreciation and interest figures | 55 or 56 |
| 100 new figures, other companies | 96 |
| 100 new figures, other companies, after the last large fixes | 96 of the 97 that could be checked (99%) |
| 250 reasons for empty ratios | 231 |

The causes of the errors found were fixed after each check, so only the fourth row measures figures close to the present state. It has 5 of each figure, too few to judge one figure on its own. After it, fixes to debt, equity and the reasons were made; the 50 companies whose equity changed were compared with their balance sheets. The reasons have not been checked again since their last fix. 17 figures of every company were also compared by a second reader with the printed statements.

## Limits

- Prices come from Yahoo and stay in the store folder. Don't publish them.
- Only US accounting rules are read. Foreign companies that file 20-F or 40-F are not read.
- Bank regulators' reports are not read yet, so banks have no regulatory capital ratio.
- Companies that were delisted are not in the SEC's list of tickers.
