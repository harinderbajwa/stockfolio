# Company rating, version 0.1

A letter from A to E for how a company compares with similar ones, worked out from its SEC filings. It says nothing about when to buy, and has not been shown to predict returns. The Charts page shows the letters of normal companies.

## Run it

```sh
cd data-service
python3 -m rating --data datasets --before datasets-a-year-ago --out ratings --as-of 2026-12-22
python3 -m rating.app --ratings ratings --datasets datasets --store store      # the file the website reads, without any price
python3 -m rating.outcomes --store store --out ratings    # the tests; downloads about 60 quarterly files from the SEC once
```

`datasets` comes from `python3 -m filings build`. `--before` is optional and adds what changed since then.

## Update the website

```sh
python3 -m rating.update --work work      # about two hours with an empty store, 16 GB of disk
```

One command downloads everything fresh, picks the companies, rates them now and as of a year ago, and compares the result with the letters on the website. A stopped run goes on where it was. It replaces `data/company-rating/ratings.json` only if nothing looks wrong, and writes `work/report.md` with the changes either way. These stop it (limits in `update.py`):

- fewer than 97% of the companies have a price, or more than 1% could not be read
- 5% fewer letters, or more than 3% of the companies lost theirs
- more than 6% of the letters moved by two or more, or more than 2% among companies without a new report

Ratings need this about once a month: the page warns after 45 days and hides the letters after 120.

## From figures to a letter

1. **Place.** Each ratio gets a place from 0 to 100 among comparable companies: the same industry and size half, else the industry, the sector, or all. A group needs 20 valid values.
2. **Factor score.** The average place of a factor's ratios. It needs two of them, and half of those that apply.
3. **Score.** The weighted average of the factors. A missing factor can lower it, never raise it. The score is not a percentile.
4. **Letter.** The company's place by score among companies of its kind with sufficient coverage: A is the top 10%, B the next 20%, C the middle 40%, D the next 20%, E the last 10%.

Weights: valuation 25, growth 25, profitability 18.75, financial strength 18.75, earnings quality 12.5. Forecast revisions wait for version 0.2, and price momentum is left out on purpose. All numbers are in `model.py`.

**Coverage.** `Sufficient coverage`, `Partial` (shown as provisional), `Limited` (a bank without a capital ratio), `Not enough data` (no letter). `Not rated yet`: insurers, lending funds, other financial companies, and drug developers without profits.

## What it writes

| File | One row per |
| --- | --- |
| `company_ratings.csv` | company: letter, coverage, checks beside the letter, changes |
| `factor_scores.csv` | company and factor |
| `metric_rankings.csv.gz` | company and ratio, with the group it was compared with |
| `sensitivity_scenarios.csv.gz` | company and other way of rating it |
| `model_registry.json` | the rules and fingerprints of the code |
| `validation_results.csv` | outcome and period of the tests |
| `internal_scores.csv` | company, also those without a letter. For checking only, don't show it |

## Tests against what happened next

Ratings were rebuilt for June 30 of 2012 to 2025 from what had been filed by then, for every company with a public float of at least $300 million. Companies that later failed or were bought are included. The pass marks were set before the first result.

Normal companies, A to E:

| Outcome | 2012-2018 | 2019-2024 | Pass mark | Result |
| --- | --- | --- | --- | --- |
| Bankruptcy or negative equity within 2 years, % | 2.1, 2.6, 2.9, 4.4, 11.0 | 1.9, 2.4, 2.7, 4.8, 15.6 | E at least twice A, in order | Passed |
| Return on assets a year later, points above the industry | 6.2, 2.9, 0.1, -2.2, -4.9 | 7.9, 4.0, 0.1, -2.6, -6.4 | in order | Passed |
| The same, three years later | 4.7, 2.4, 0, -1.7, -3.5 | 5.4, 2.6, 0, -1.8, -3.8 | in order | Passed |
| Within one letter a year later | 87.7% | 87.3% | 85% | Passed |
| Share price return and largest fall | not tested | not tested | | Not proven |

"In order" allows one neighboring pair the wrong way round.

- **Valuation is not in these tests**, because there are no free prices for companies that were delisted. They cover the other four factors only.
- **Banks:** later return and stability are in order, but only 4 of about 2,100 ratings were followed by distress, two of them A or B ones and none D or E. The letter must not be read as a bank's safety.
- **REITs:** later return is in order, but letters change too much (81% and 85% within one letter, just below the mark), and distress was in order only in the second period.
- **Good companies tend to stay good**, so part of the return result is no surprise. Among companies with about the same return on assets today, a better letter still went with a higher return later, though the differences are smaller.
- **Before 2015** many companies had filed too little machine-readable history, so letters were compared with few companies in 2012 and 2013. Leaving those years out changes little.

## Groups for banks, insurers and REITs

These get no letter. `groups.py` puts them in the top 30%, middle 40% or bottom 30% of their own kind, by the average of this year's and last year's score, without the price. Banks and REITs use the score above. Insurers use four figures: return on equity, return on assets, equity to assets, and the growth of equity in a year. `rating.update` makes the groups, because they need the datasets of a year earlier.

Tested on the same past ratings, 2013-2018 and 2019-2024. The first try, with one year's score, missed the stability marks narrowly. Averaging two years was the only change, tried once, on the same companies, so it is weaker proof than new data.

| Outcome | Banks | REITs | Insurers | Pass mark |
| --- | --- | --- | --- | --- |
| Return on assets a year later, top minus bottom group, points | 0.29, 0.32 | 2.31, 3.48 | 3.09, 4.57 | in order, and 0.1 for banks, 0.5 for others |
| The same, three years later | 0.24, 0.20 | 2.03, 3.10 | 2.95, 4.27 | the same |
| Went from top to bottom or back in a year | 0.7%, 1.2% | 0.4%, 1.9% | 0.4%, 0.5% | 5% at most |
| Still in the top group a year later | 76%, 71% | 76%, 80% | 80%, 81% | 60% |
| Still in the bottom group a year later | 78%, 70% | 78%, 75% | 77%, 69% | 60% |

Too few of them failed to say anything about safety, and share prices were not tested.

**Other weights.** Doubling strength and quality spots distress a little better (0.66 and 0.72 against 0.65 and 0.70, where 0.5 is no information) and keeps letters more stable, but follows later return less well (0.47 and 0.48 against 0.50 and 0.50). Equal weights follow later return best.

## How often sales keep growing

```sh
python3 -m rating.odds --store store --past store/past/past.pkl    # half a minute; writes ../data/growth-odds.json
```

It needs `companyfacts.zip` in the store and `past.pkl`, which `rating.outcomes` makes. Each case is an ordinary company on June 30 of 2012 to 2025 with a public float of at least $300 million, including those that later failed or were bought: 25,082 cases of 3,452 companies. Cases are grouped by the growth of the last year and by yearly sales. A year's growth is read from that year's annual report, which prints the year before beside it. Companies that stopped reporting before the time was up are left out of the count, and the page says how many.

The test makes the counts from what was known by June 2019 and compares them with what followed from later starts, for growth of 0, 5, 10, 15, 20 and 30% a year:

| Years | Error with groups | Without groups | Largest gap between said and happened |
| --- | --- | --- | --- |
| 1 | 0.178 | 0.195 | 6 points |
| 2 | 0.178 | 0.184 | 8 points |
| 3 | 0.175 | 0.175 | 10 points |

Over three years the groups help for growth of 15% or more a year and not below it. Over five years the counts were off by up to 19 points, because sales everywhere grew faster after 2020, so the website doesn't show five years. Other groupings were not tried.

## Past cases, for "Similar past situations"

```sh
python3 -m rating.history --store store    # first run about 20 minutes, mostly names and prices; writes ../data/past-cases.json
```

It needs `companyfacts.zip` in the store and `past.pkl`, which `rating.outcomes` makes. Each case is an ordinary company on June 30 of 2012 to 2025 with a public float of at least $300 million, with only what had been filed or traded by that day: four business scores, sales growth, sales, profit, price tag, how the price had moved and its usual swings. `report` is the number of the SEC filing behind it.

- **How a company ended** comes from its own filings: `bankrupt` (8-K item 1.03), `bought` (the listing ended with a change of control or after a vote on a merger), `left` (the listing ended for another reason, a new holding company included) or `silent` (no report for 300 days). Bankrupt companies often go on, so later cases of them can exist.
- **Left out:** companies that were already off the stock market on that June 30, or never on it.
- **Prices are not in the file.** Price-based figures (the past year and three months against the S&P 500, and the usual daily swing) are only given as a tenth of all cases, 0 to 9, with the limits between them under `limits`. Companies without any price keep their place in the list with those fields empty.
- **What followed** is the price move over the next year and the same against the S&P 500, without dividends, only as the number of a band. The limits between the bands are under `moves`, in percent. Both are empty when no price can be found.
- **Names** are those of the time; a name with a day beside it was used until then.
- **Industry** is the SEC's present code, not that of the time.
- **Prices of companies that are gone** come from the SEC's fails-to-deliver files (`gone.py`), about 470 MB for June 2011 to July 2026, read once with `SEC_CONTACT` set. A row has the closing price of the trading day before, not adjusted for splits. A company is found by its name of the time, never by its ticker. A split counts only when the share count in its reports changed too. When a company went within the year, its last price counts. Under `gone`, by year and company: ticker then, past year and three months against the S&P 500, usual daily swing, and the moves over the next year and three months. These may be in the file, because the SEC publishes the prices.
- **How well that works:** on 12,570 cases with a known price, found by name in the same way, the next year's move was within 2 points for 98.4% and off by more than 25 for 0.7%, mostly spin-offs, which these prices don't show. The past year, three months and usual swing were in the same or the next tenth for 99%, 96% and 95%. The first tries missed the marks; splits and days were handled wrongly.

The file has 23,641 cases of 3,447 companies; 22,173 (94%) have a result for the next year, up from 70% with Yahoo's prices alone. The 5,733 that were missing did worse: 10.0% of them lost more than half in the year, against 4.7% of the others.
