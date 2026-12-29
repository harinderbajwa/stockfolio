# Stockfolio

Stock charts and technical analysis for members. Visitors must create an account before they can open the charts. The site owner manages members and switches features on and off from an admin area that only the owner can see.

- **Next.js 16** (App Router) for the site, deployable to **Vercel**
- **Supabase** for sign-up, login, email confirmation, password reset and the member database
- **lightweight-charts 5** for the chart workstation (candles, volume, SMA/EMA, Bollinger, RSI, MACD, stochastics, compare, price levels, CSV import)

Price data is a saved daily snapshot from Yahoo Finance in `data/prices/` (five years, 11 tickers). Members can type any other US stock or ETF ticker, or search by company name; those prices are fetched from Yahoo Finance on demand and cached on the server. All price data is served only to signed-in users. Each member can keep their own watchlists (table `public.watchlists`). While the market is closed, `/portfolio` and `/charts` also show the latest pre-market or after-hours price, labeled with its time (`src/lib/session.ts`). Directions, alerts, charts and portfolio totals use regular trading hours only, because few shares trade outside them. While the market is open, the prices on `/portfolio`, `/charts` and watchlists update every 15 seconds (every minute otherwise, and not in a background tab), and `/charts` picks up new candles and reads the chart again every 5 minutes. All members share one server-side price check (`src/lib/quotes.ts`), so more visitors do not mean more requests to Yahoo. Licensed live data comes later.

## What's in the app

| Page | Who | What |
| --- | --- | --- |
| `/` | everyone | Home page: what the app does, an example with made-up companies, and what our tests showed (the figures are in `src/app/page.tsx`; update them when a rule is measured again) |
| `/scorecard` | everyone | How often our saved price ranges turned out right, live, with the past-price tests kept apart |
| `/signup`, `/login`, `/forgot-password` | signed out | Account creation and sign-in |
| `/charts` | members | The chart workstation, with "Markets today" on top |
| `/find` | members | "Find stocks": every stock has a catch (none of the 503 stocks of the scorecard had a yes to all six of our questions on December 27, 2026). So a member picks the one thing they want most, sees what it usually costs, and takes out the catches they can't live with. Every stock left is shown with its own catches, from A to Z. The same for everyone, never ranked. Questions, limits and what each has meant in our tests are in `src/lib/chart-rules/find.js`; raise `FIND_VERSION` when one changes. |
| `/find/dividends` | members | "Stocks that pay you": what each of the 503 stocks pays in a year on an amount the member types, beside how often dividends with as many warning signs were cut within a year. The four signs and the test on past payments are in `src/lib/chart-rules/dividend.js` (`DIVIDEND_TEST`). Banks, insurers and property companies are shown without odds, as they were not tested. A stock opened there is shown beside the payers of the same industry that are about as bumpy (`alike`), those that pay less included; it is a fixed rule that never reads what a member owns. From A to Z, the same for everyone. The "Dividends" tab on `/portfolio` shows what the member's own stocks pay, by month; the five that pay most, with a box to try another number of shares (`top-payers.tsx`, arithmetic only, nothing saved); it also estimates each stock's next payment from earlier ones (`nextPay`, `NEXT_TEST`), not from announced dates; share counts never leave the browser. |
| `/tip` | members | "Check a tip": enter a stock somebody recommended, and the price they promised, and see what the tip left out. The rules are in `src/lib/chart-rules/tip.js`, with a table of how often a price that far away was reached (measured on past prices, see `TIP_TEST`). The same for everyone; the promised price never leaves the browser. |
| | | "Did its managers buy shares?" on Tips and on the Company tab of Charts is a plain fact from their reports to the SEC (`src/lib/insiders.ts`), always beside how little it has meant (`INSIDER_TEST`). It needs `SEC_CONTACT` in Vercel and is hidden without it. Never make it a signal: it did not pass our test. |
| `/account`, `/account/password` | members | Change name or password; connect Robinhood or Schwab and choose the settings; list, pause and delete email alerts and picked prices |
| `/alerts/unsubscribe` | anyone with the link | Stop one alert from the link in its email |
| `/admin` | the owner only | Member list, invite by email, suspend/restore, delete, and feature switches |
| `/admin/rules` | the owner only | Every rule behind the directions and signs, in the order it is used, with its numbers, source videos and how much it matters per holding time; mark rules as reviewed and leave notes |

**The first account created becomes the owner**, and is the only account that can open `/admin`. Everyone after that is a member. The database allows exactly one owner, so nobody can be promoted.

Feature switches in `/admin` (migration `20261222200000_owner_and_features.sql`): new sign-ups (off = invite-only), compare tickers, CSV import, price lines, Research AI. The sign-up switch is also enforced inside the database, so it can't be bypassed by calling Supabase directly; invited emails still get in.

**How bumpy is it?** on `/charts` shows a calm-to-bumpy label, the prices a stock is likely to stay between for three months, and its usual move around earnings (`src/lib/chart-rules/risk.js`, dates from `/api/earnings/[symbol]`). It says how far a price may move, never which way. The label limits, the odds and `RISK_TEST` come from a test on 320 US stocks; measure again before changing them.

**Company rating** on `/charts` gives a letter from A to E for how a company's reports compare with those of similar companies. It never changes the direction, and the page must not say that it predicts the price: that was not shown. The wording is in `src/lib/chart-rules/company.js`, the card in `src/components/charts/company.js`, the data in `data/company-rating/ratings.json`, served to signed-in users by `/api/company/[symbol]`. The file is made by hand with the data service, see [data-service/rating/README.md](data-service/rating/README.md); make it again after each earnings season. The card says so when a rating is over 45 days old, and shows no letter after 120 days. Banks and REITs have no letter, because their tests did not all pass. The file holds no prices, because this repository is public.

**How did I do?** (`/portfolio/results`) sets a member's uploaded trades against the S&P 500: each purchase is compared with putting the same money in SPY on the same day and taking it out on the day of the sale, with dividends on both sides. It also shows which habits cost them money, and says so when that comes down to one stock or a handful of trades. The sums are in `src/lib/results.ts`, served by `/api/portfolio/results`. It needs Robinhood's account activity report, because linked accounts have no dated trades.

**Taxes** (a tab on `/portfolio`) works three things out from a member's uploaded trades: the gains and losses taken in a year, losses that the IRS's 30-day rule ("wash sale") blocks across all their uploaded accounts, IRAs and automatic purchases included, and which shares pass one year next. The rules, with their sources and what they can't see, are in `src/lib/tax-dates.mjs`, checked against the examples in 26 CFR 1.1091-1 (`tests/tax-dates.test.mjs`) and served by `/api/portfolio/tax`. Every stock gets the same arithmetic, and the tab never says what to sell or what to replace it with. US federal rules only; oldest shares are counted as sold first. "What if you sold some today?" lets them pick stocks and shows the year's federal tax from their portfolio now, after the sale and the difference, with their income tax apart, and sets the loss or gain on those stocks against the change in tax, and what waiting for one year would change; nothing is picked for them. It works from two answers (how they file and about what they earn) that stay in the browser. The sums and the IRS rates of each year are in `src/lib/tax-estimate.mjs`: **add the next year's table to `RATES` each fall**, or the newest one is used and named.

**Losses** (a tab on `/portfolio`) shows the stocks a member owns below what they paid, as boxes whose size answers the question they tap: dollars lost, rise needed to get back, tax saved, part of the portfolio, or days until some pass one year. A tap on a box sets waiting, adding, selling half and selling all side by side. The order is always the member's own question: it never blends them into one score or says what to do first. The sums are in `src/lib/losses.mjs` (`tests/losses.test.mjs`); tax and dates need the uploaded report, as on Taxes.

**How rough could it get?** on `/portfolio` shows what a 20% market fall may cost, the likely worth in three months and which stocks carry most of the ups and downs (`readMix` in the same file, served by `/api/portfolio/risk`). `MIX_TEST` holds the test results.

**Scorecard** (`/scorecard`) saves the ranges of "How bumpy is it?" once a week for a fixed list of stocks (`data/scorecard/stocks.json`) and later compares each with the closing price on its last day. Run `supabase/migrations/20261223120000_saved_ranges.sql` to switch it on. The job is `/api/cron/scorecard` (`src/lib/scorecard.ts`), run by `vercel.json` after the close on weekdays; it needs `CRON_SECRET`. The owner can also run it from `/admin`. The database lets a saved range be filled in once and never changed, deleted or added with an old date. Ranges and results are kept as a change from the starting price, so the public page shows no Yahoo prices. When the range formula changes, raise `RANGE_VERSION`; when the scoring changes, change the rules written on the page too.

**Lists of Find stocks.** The same job saves, once a week, which of the six answers each stock had. Run `supabase/migrations/20270101000000_found_lists.sql` to switch it on; without it `/find` works but keeps no score. Three months later `/find` and `/scorecard` show how the usual stock with those answers did, next to all of them, misses included. Lists are never written afterwards (the database refuses it).

**Daily record** (`/admin/record`, owner only) saves everything we work out after every close, for the stocks of the scorecard, the main funds and every stock a member follows or owns (only the ticker, not who): the ranges, the company letter, and for each of the four holding times the direction, the rules behind it, and the two prices the chart points at with the chance of each. It is the same for everyone: nothing in it depends on who owns the stock. Rows saved before version 2 of the record also hold the wording of the earlier version of the site, which only the owner can see. After 1, 5, 15, 21, 63, 126 and 252 trading days it adds what happened, with the highest and lowest price on the way, so any price someone picks for a plan can be checked later. Run `supabase/migrations/20261226000000_daily_record.sql` to switch it on. The job is `/api/cron/record` (`src/lib/record.ts`, the rows in `src/lib/chart-rules/record.js`), run three times a night by `vercel.json` with `CRON_SECRET`; a later run picks up what an earlier one left. Rows can be added but not changed, deleted or dated back. Raise `RECORD_VERSION` when any rule or formula in it changes, and only add to `RULE_CODES` at the end. It takes about 30 MB a month and stops at `FULL` (420 MB in the whole database), because Supabase's free plan has room for 500 MB.

**Research records** are what our research says about each stock, saved with a date, a number (1, 2, 3 for each stock) and its sources. Charts shows the last one beside the direction and opens the older ones; the page itself stays live. Every member reads the same record, and nothing about any member goes in: `src/lib/chart-rules/research.js` makes it from prices, SEC reports and the earnings calendar alone. It has the direction, the comparison with the market, the likely range and the evidence that disagrees for all four time frames, and the company, its last report and the links. News and similar past situations are not in it. The nightly job of the daily record makes them (`src/lib/research.ts`), for the same stocks: a new one each week, and sooner when the direction over months or years, the company letter, a report or our rules change. When a part can't be loaded, no record is saved that night, because the database refuses every change, deletion and back-dating. Raise `RESEARCH_VERSION` when a rule or a wording in it changes. Run `supabase/migrations/20261229000000_research_records.sql` to switch it on; until then Charts works without them. They take roughly 115 MB a year.

**Rules** (`/admin/rules`) is read-only for the rules themselves. It is put together from the files the directions are made from, `src/lib/chart-rules/library.js` (names, points), `lessons.js` beside the page (technical text, videos), `settings.js` (every number the rules use), `catalog.js` beside the page (grouping, order, everyday wording, holding times) and `impact.js` (how often each rule matters, measured on past prices; measure again after changing a rule). A new rule needs a place in `catalog.js`; until then it shows under "Not sorted yet". Reviews and notes are kept in `public.rule_reviews`: run `supabase/migrations/20261222230000_rule_reviews.sql` to switch them on. When a reviewed rule or one of its numbers changes, the page says so.

Access rules live in three places, so a mistake in one doesn't open the door:

1. `src/proxy.ts` redirects signed-out visitors away from `/charts`, `/account`, `/admin` and `/api/prices`.
2. Each page and server action checks again with `requireUser()` / `requireAdmin()` from `src/lib/auth.ts`.
3. Row level security in Postgres: members can read only their own profile, can't change roles and can't change feature switches. The admin area uses the secret key on the server only.

## "Not advice" wording

The full text, the short line and their version are in `src/lib/terms.ts`. People tick a box under the full text to create an account. Members who never saw it (they joined earlier or were invited) get the same text once, in place of the first page with research they open. The version, time and place are kept in the account's `app_metadata.terms` in Supabase, which only the secret key can write; this decides who is asked. A lasting record with the exact text goes to `public.agreements`: run `supabase/migrations/20261225100000_agreements.sql` to switch it on (it also picks up everyone who agreed before). The site can only add to that table, and a record stays when its account is deleted. The owner sees it, and downloads it, at `/admin/agreements`. The second part of the text says what is saved from a plan and how it may be used, so change it when that changes. Raise `TERMS_VERSION` when the text changes: everyone is then asked again. A new page with research or price ranges needs `<NotAdvice />`, and, if it is for members, the `user.agreed` check that `/charts` has.

## Plans members write

Everyone reads the same research, and each member writes their own plan: why they want to own a stock, what they will do when something happens, and what we should watch (a price, sales growth, the company letter, a change of managers, their own question at each report, a date). The site never suggests a price or a reason and never says what to do. Run `supabase/migrations/20261226100000_member_plans.sql` to switch it on. Until it is run, Charts says that plans are not set up yet. With `20270102000000_combined_watches.sql` a plan can also wait until everything it watches is true at the same close, and watch for faster sales or a fall of the S&P 500; until it is run, the site hides both. Whether one thing is true now is decided in `src/lib/watching.mjs`, for the page and the daily check alike.

- **Charts**: `PlanPage` and the rest of `src/components/plans/`. `chart-engine.js` still does the work and hands what it knows to `onFacts`. The wording is in `src/lib/chart-rules/points.js` (the gist and the tiles), `facts.js` (what the chart did) and `means.js` (every reason).
- **Portfolio**: `src/components/portfolio/plans.tsx`.
- **The daily check**: `/api/cron/plans` (`src/lib/alerts/watch.ts`), run by `vercel.json` after the close with `CRON_SECRET`. It notes what happened, shows it on the site, and sends one email per plan (`plan-email.ts`) if email is set up. The buttons in the email answer "Is your reason still true?".
- **The record**: `plan_log` keeps every reason, answer and decision with the day and the price. Members can add to it, not change it, and it goes when they delete the plan. Only the member can read it through the site.

- **Looking back**: with each decision a member can say how sure they are and why. "Your decisions" on the Portfolio page (`decisions.tsx`, `src/lib/look-back.ts`, `/api/portfolio/decisions`) asks later whether that reason turned out to be true, and only then shows what the price did next to the S&P 500, so luck and good judgement are counted apart. Not acting counts as a decision too. We look back after 7 days, 30 days, 3 months or 6 months, by how long they planned to hold (`LOOK_BACK`). Needs `supabase/migrations/20261226200000_decision_reviews.sql`; until it is run, decisions are saved as before.

- **How often does that happen?** When a reason counts on sales growing by some percent, the plan shows how many similar companies managed that (`src/components/plans/odds.tsx`, `src/lib/odds.ts`). The counts are in `data/growth-odds.json`, made by `data-service/rating/odds.py` from annual reports. Ordinary companies only; the member always gives the number.

- **Fresh look**: a member's reason beside today's research, with what they paid and their gain hidden, also while they note a decision, for the stocks they own (`fresh-look.tsx`, opened by `/charts?fresh=1#KO`). While it is open, `stock-plan.css` hides the rest of the page. Only the line with the stock's name and price stays, so what they paid must not be added there.

- **Their own patterns**: while a member decides, `decide.tsx` shows what came of the same kind of decision before, how often their reason held at each level of sureness, and, when they just said their reason no longer holds, how often they kept the stock anyway (`src/lib/patterns.ts`). Counts only, and only from five cases on.
- **Where the evidence disagrees**: under the research on Charts, facts about a stock that point different ways, two by two: the company against its price, the last report against what the price did on it, the business against its price tag, and growing sales against a loss (`src/lib/chart-rules/conflict.js`, `src/components/plans/conflict.tsx`). There is no score and no "mixed" label. All four pairs were tested on 2012 to 2025 and say nothing dependable about the year after. The results are on `/scorecard/evidence` (`src/lib/conflict-results.ts`); measure again after changing a rule. The price tag comes from the monthly rating, so it is left out once the price has moved more than 20% since. Funds and crypto do not get the card.
- **What could I lose?**: what a bad stretch and the stock's worst fall so far would do to an amount somebody types (`src/lib/chart-rules/lose.js`, `src/components/plans/lose.tsx`). The bad stretch is the low end of the range in the picture; `LOSE_TEST` says how often prices fell further at some point on the way. Measure it again when the range formula changes. The amount stays in the browser and never comes from what the member owns. A "bad year, 1 in 20" figure failed its test, so don't add one.
- **Similar past situations**: the 20 companies of each June 30 from 2012 to 2025 that looked most like this one does today by their reports (four business scores and yearly sales), what became of all of them, and one example per year with a similarity score (`src/lib/chart-rules/similar.js`, `src/lib/similar.ts`, `src/components/plans/similar.tsx`). 30% of the past cases have no price at Yahoo today, mostly because the company was bought or failed later. So matching must never ask for a price, and a match without one is counted, never replaced by the next closest. Prices of companies that are gone come from the SEC (`data-service/rating/gone.py`), and they did worse than the others, so never leave them out. The cases are in `data/past-cases.json`, made by `rating.history` in `data-service/`, without Yahoo's prices, because the repository is public: the next year's move is stored as a band a few points wide, and the prices of the examples are read from Yahoo when somebody looks. On 13,900 past cases the matches said nothing about how a stock did a year later, so the card must not call them a forecast. Ordinary companies with a rating only.
- **What changed**: the first tab on Portfolio shows what changed in a member's stocks since their last visit, and nothing ordinary. `src/lib/since.ts` holds the rules (what they asked us to watch, earnings reports, SEC filings about large events, and price moves that beat 95% of equally long moves in the past year), `src/lib/briefing.ts` collects the data. Visits are kept in `member_visits` (migration `20261227200000_member_visits.sql`); coming back within 4 hours is the same visit, and a visit is not noted when a part could not be loaded. Members can also get it by email on the morning after a trading day, only when something changed since the last email and their last visit (`/api/cron/changes`, `src/lib/alerts/changes.ts`, migration `20261228000000_change_emails.sql`, off until they turn it on). `/api/portfolio/since` shows a signed-in member an example.
- **Decision Replay**: with every decision, `src/lib/known.ts` saves what our research showed at that moment (`facts` in `plan_log`, migration `20261227000000_decision_replay.sql`). When the time is up, "Your decisions" shows that list and the reason first, asks "Knowing only this, the same again?", and only then what the price did. The list is never made again later, holds nothing about what a member owns, and lines are never changed. We never grade a decision. Trades from an uploaded report can be replayed too: `src/lib/rebuild.ts` puts together what was public before that day (prices up to the close before, SEC reports filed before, earnings announced before), marks it as rebuilt and says what is not known. `/api/portfolio/replay` sends what came of it only after the answer is saved in `trade_replays` (migration `20261227100000_trade_replays.sql`). "When you buy and sell" (`src/lib/moments.ts`) counts what was known at those moments, such as an earnings report within a week, beside how common the same was on any day of the year before. It never says what came of it. **Recorded and rebuilt stay apart** (`src/components/portfolio/basis.tsx`): a decision recorded at the time has its reason, time frame and facts saved; a trade from a report has none of them, and its review uses the member's time frame of today. Each kind has its own part of the page with a header that says what was saved, and a recorded decision says what it lacks. "Right or lucky?" and the patterns count recorded decisions only, and any count that holds both must say how many of each. Never put both into one number about how well someone decides.
- **What your reasons share**: `src/lib/shared-reasons.ts` looks for the same words in a member's reasons: a list of things outside a company, such as AI, tariffs or interest rates, and names such as Nvidia. Portfolio shows the stocks and the money behind each, and a stock's plan names the other stocks. It only says that reasons mention something. To add a theme, add its words to `THEMES`.
- **Inside your funds**: the Map tab on Portfolio also shows how much of each company a member owns once their funds are opened up ("Nvidia is 17% of your money, not 9%"), and which funds are at least half the same. `data/fund-holdings.json` holds what 206 common stock ETFs reported to the SEC (form N-PORT); `src/lib/inside.ts` adds it up. **Run it again once a quarter**, about two months after the quarter ends: `cd data-service && python3 -m funds` (one to two minutes, needs `SEC_CONTACT`). Add a fund by putting its ticker in `data-service/funds/list.txt`. It never says whether something is too much.
- **What moved together**: the Map tab on Portfolio starts with one bar of all the money, with holdings that went up and down together side by side. `src/lib/chart-rules/together.js` takes the S&P 500 out of a year of daily moves, puts holdings together when the rest matches, and names the group after the fund it moved most like, such as "chip stocks" (`FUNDS`). `TOGETHER_TEST` holds the test on made-up past portfolios. It says what happened, never why, and never that one holding will follow another. Taking out a version of the S&P 500 in which every company counts the same was tested too and did worse. `/api/portfolio/together` gets tickers only, never amounts.

**No page says what to do.** Everything in `src/lib/chart-rules/` says what happened, for every member the same. An earlier version of the site had buy, hold and sell wording, for people who own a stock and people who do not. It was removed in December 2026 and is only in the git history. `scripts/check-wording.mjs` runs before every build and stops it when that code comes back, when a member's page uses the charting lessons (`src/app/admin/rules/`, for the owner only), or when a page or email says things like "do not buy" or "wait for a better price". It knows a list of phrases, so it catches the usual wording and not every possible one.

## Guide for new members

Opens by itself once, after a member agreed to the wording, and goes through every feature on the real pages, one step at a time (`src/lib/guide.mjs`, `src/components/guide.tsx`). It leaves out what is switched off for them. Where they stopped is kept in their Supabase user metadata (`guide`), so it goes on there, also on another device. "Guide" in the menu opens it again.

**A new feature for members needs a step in `guide.mjs`.** `npm test` fails when a page in the menu, a tab or a feature switch has none, or when a step points at something that is no longer in the code.

## Portfolio assistant and research are kept apart

Two parts, on purpose. **Research** (Charts, Events, Scorecard) is the same for everyone. It never asks for or reads how many shares a member has, what they paid or how much money they have. Charts knows only two things about them: their time frame, which picks the charts to read, and, for their own plan, whether they own the stock. The **portfolio assistant** ("Ask about your portfolio" on Portfolio) is a bookkeeper and calculator for the member's own records, and gives no research and no advice.

- There is **no AI** in the assistant, and nothing a member asks leaves the app or is saved. `src/lib/assistant/sort.mjs` sorts a question by fixed rules, `answers.ts` works out the figures with the same code as the rest of the site, and every sentence is written beforehand.
- A question about what to buy, sell, hold or pay gets one fixed answer. The rules will miss some. That does not lead to advice, because there is no sentence in the code that gives any: a missed question gets the member's own figures, a link to Charts or the list of examples. `scripts/check-wording.mjs` checks the wording before each build.
- Whose records it reads comes from the session, each query names that member (`member.ts`), and row level security limits it again. It never uses the admin client.
- It writes nothing. An alert is only proposed, and saved to the member's plan when they press the button.
- `npm test` goes through a long list of questions, also before each build. When rules met new questions for the first time, 18 of 30 and 6 of 20 "should I" questions got the fixed answer, and 35 of 37 and 18 of 20 ordinary ones the right function. The rules were then widened, so today's full score says little about questions nobody has tried.

The **Research AI** ("Ask about our research on …" on Charts) explains the newest saved research record of the stock on screen. It is off until the owner turns it on in `/admin`, and stays hidden without a key.

- **What goes in:** the question and that record with the one before it, as a list of facts (`factsOf` in `src/lib/research-ai/rules.mjs`). It always gets all four time frames, not the one a member chose. `ask.ts` calls the AI and is never told who asks. The AI has no tools, no internet and no database.
- **What never reaches it:** questions about what to buy or sell, about what will happen, about the person who asks, and about another stock (`gate`). They get a fixed answer, the same for everyone.
- **What comes back:** at most four sentences, each naming the facts it rests on, without any figure. The page puts the figures under it from the record. `checkAnswer` throws away a draft with a number, trading or forecast wording, an unknown fact, or a name that is in none of its facts. A second model then compares each sentence with its facts. After two failed drafts the member is told that there is no answer.
- **The same for everyone:** the first answer to a question is saved for that record and given to all who ask it in the same words. In other words the wording can differ, but not the facts it can use. Only a fingerprint of the question is saved.
- **Limits:** 20 AI answers a day for a member and 200 for everyone (`route.ts`). Saved and fixed answers don't count.
- These checks lower the risk, they don't remove it: a rule can miss a phrasing, and a sentence can put its weight wrongly. `tests/research-ai.test.mjs` tries to get around them with made-up replies. Raise `AI_VERSION` when the instructions or checks change.

To switch it on: run `supabase/migrations/20261230000000_research_ai.sql`, make a key in the Claude Console with a monthly spending limit, add it to Vercel as `ANTHROPIC_API_KEY`, have a lawyer look at the wording and behavior, then use the switch in `/admin`. Answers are written by Claude Opus 5.6, which needs Anthropic's normal 30 days of keeping requests, and checked by Claude Haiku 5.5. When a safety filter declines a question by mistake, another Claude model answers it under the same checks.

The **guided journal** on Charts asks up to five fixed questions (`src/lib/assistant/journal.ts`), one at a time, and fills in the member's plan with the answers. It is the same list for everyone. Somebody who does not know what to write taps a common answer (`choices.mjs`) and changes it. Those are the same for everyone too, whatever the price or our research says, and include reasons such as "I’m waiting to get back to what I paid". Their first tap only decides what comes first in the next questions. It never comments on an answer, calls one better, fills in a number, or asks about age, income, goals or risk. No AI.

## Charts page: three levels of detail

One line on top (which stock, its price, the time frame), then the picture and the member's plan, then tabs. `Layout` in `chart-app.tsx` has the boxes, `chart-engine.js` fills them by their `data-el`, and `tabs.js` shows one at a time. The menu is a slim bar (`.rail` in `globals.css`).

**A member's own buys and sells** are drawn on the chart and listed under Yours, from the report they uploaded (`trades.js`, `drawTrades` in `chart-engine.js`). They are their own record, and nothing on the page is worked out from them. How many shares they have, what they paid and their gain are only on Portfolio.

"Markets today", on top of `/charts`, shows how the main markets and 11 groups of US companies moved, and why (`src/lib/market.ts` for the rules, `src/lib/market-data.ts` for the data, from Yahoo Finance). A move is compared with the last 60 trading days: about one day in five counts as bigger than usual, and the rest are called normal movement, without a cause. For a group that left the market behind it looks for a linked price (oil, gold, interest rates), one very large company, and headlines, and otherwise says that no clear reason was found. Headlines are matched by strict word rules, so some that fit are missed. Everyone shares one answer per server, made at most once a minute. It also counts how many of the 503 stocks of the scorecard rose, on the day and over three months, and says when the S&P 500 went one way and most stocks the other (`src/lib/chart-rules/breadth.js`). That count takes 26 requests to Yahoo, so it is made every 5 minutes, or every 30 when the market is closed. It says what happened; whether it says anything about later was not tested, so the page must not suggest it.

`/charts` is written for people new to investing. Chart health and Key numbers open in steps: the answer, the reasons in everyday words, then the full technical read. The plain wording is in `src/lib/chart-rules/plain.js` and `facts.js`; they only reword what the engine found, so a new rule in `engine.js` needs a sentence there too. Chart health reads the main view of the chosen time frame, with its big picture chart above it (`readHealth` in `ladder.js`), so its answer can differ between time frames. Every direction is given with its period (`PERIOD` in `plain.js`), because a stock can fall for days while it rises for months. Chart settings, compare, indicators and CSV import are behind **Customize**.

**Do you own this stock?** under Yours is a yes or no (table `public.holdings`, migration `20261221230000_holdings.sql`). It puts the stock on Portfolio, and changes nothing about the research. Shares and the price paid are typed in on Portfolio, in the All stocks tab (`src/components/portfolio/own-stock.tsx`).

**How likely each price is** (`src/lib/chart-rules/chance.js`): the chance that one of two prices is reached first. It comes from the distance to each price, the stock's usual daily move and the time frame, not from the direction. Only the daily record uses it today; measure again before changing the formula.

**Every reason** (tab) lists everything the page says about a stock, line by line. "Why we say this" under each line opens the numbers used, our rule, how it did in our tests, what we don't know, and links to check it. The lines are written in `src/lib/chart-rules/means.js` and drawn by `src/components/charts/means.js`; the data comes from `/api/about/[symbol]`. Four rules to keep:

- **Industry** (`group.js`): only the 12 of 38 industry funds that passed our test on past prices may say how much of a fall matches the industry. The others, such as chip stocks, are shown as a plain fact. `GROUP_TEST` holds the result; test again before adding a fund.
- **This week** (`week.js`, `stories.js`, `reasons.js`, `src/lib/stock-news.ts`): what each day's move went with, in parts that add up: the whole market, the industry and the stock's own part, each with its share. News stands beside the part it is about: the company's own, and what market headlines give as the reason (`reasons.js`), only when that part counts and went that way. Two pieces of news about one part never get a share each, as prices can't tell them apart. `/api/cron/news` keeps what is worth keeping; news about the market and the industries is kept as `NEWS-SPY`, `NEWS-SMH` and so on. Under an SEC filing that stands alone in its hour, `first-hour.js` shows how the price stood an hour later, next to its industry; not under headlines, which may be written long after the price moved.
- **News as pictures** (`sides.js`, `components/plans/week.tsx`): bad news left, good news right, larger when it weighs more (kind of news times outlets, never the move of the price). The headline beside a picture opens the article. Without the AI, the words of the headline decide (`sideByWords`); they miss news that is about someone else, such as a rival. The AI (`src/lib/news-ai/`, Claude Haiku 5.5) gets tickers, company names and public headlines, nothing about members, and can only pick from fixed answers (`rules.mjs`). To use it: run `supabase/migrations/20270104000000_news_ai.sql`, set `ANTHROPIC_API_KEY` (with a spending limit), compare it with the words at `/admin/news` for some days, then turn on **News judged by AI** in `/admin`. At most 800 calls a day.
- **News and filings** (`timing.js`, `src/lib/filings.ts`): news is put next to a big day by its time in New York. News that came later can't be the reason, and news that came first is never called the reason. Filings come from data.sec.gov.
- **Last earnings result**: profit per share against what analysts expected, and the price from the last close before it to the first one after.
- **Company numbers**: from the `figures` in `data/company-rating/ratings.json`, made with the ratings each month. When a newer yearly or quarterly report is out, `newer.js` reads its figures from data.sec.gov the same day: a label is used only if it gives exactly our figure for the report before. The letter waits for the monthly update, and the page says so. The file holds no prices; market value and P/E are worked out with the price now.

**Buy in parts** was a plan members could start here: a third of a purchase now, the rest a month apart, or sooner after a 10% fall. It is no longer offered. A plan already running keeps its emails and stays under Yours until it is finished or stopped (`src/components/charts/parts.js`, `src/lib/chart-rules/parts.js`).

The **Colors** button in the top bar sets a color theme, saved in a cookie (`sf_theme`) for that browser. To add a theme, add its colors to `src/app/themes.css` and its name to `src/lib/themes.ts`. The home page keeps its own sea green look (`src/app/home.module.css`), so the button is not shown there. Its pictures are in `src/app/home/` and are made by `scripts/home-images.py`, with hills cut from the prices in `data/prices/`.

## Set up (one time, about 15 minutes)

### 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a project (the free tier is fine).
2. Open **SQL Editor**, paste the contents of `supabase/migrations/20261219000000_profiles.sql` and run it. Then do the same with every later file in `supabase/migrations/`, oldest first (for example `20261221000000_watchlists.sql`).
3. Open **Project Settings → API Keys** and copy the **Project URL**, the **publishable key** and a **secret key**.

### 2. Put it on Vercel

1. At [vercel.com](https://vercel.com) choose **Add New → Project** and import this GitHub repository.
2. Under **Environment Variables** add:

   | Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key (`sb_publishable_…`) |
   | `SUPABASE_SECRET_KEY` | secret key (`sb_secret_…`). Keep it secret. |
   | `NEXT_PUBLIC_SITE_URL` | your site's address, such as `https://stockfolio.vercel.app` or your own domain |

3. Deploy. To use your own domain, add it under **Project → Settings → Domains** and update `NEXT_PUBLIC_SITE_URL`.

### 3. Point Supabase emails at your site

In Supabase **Authentication → URL Configuration**:

- **Site URL**: your site's address (same as `NEXT_PUBLIC_SITE_URL`)
- **Redirect URLs**: add `https://YOUR-DOMAIN/**` (and `http://localhost:3000/**` for local work)

Then create your account at `/signup`. Being first, you are the owner.

### 4. Email alerts (optional)

Members choose what we should watch in their plan (see "Plans members write"). Alerts on a stock's direction, turned on in the earlier version of the site, keep running until the member stops them on `/account` or with the link in the email. They follow the time frame that was chosen then, and say when the direction changed, never what to do. The first check after a change of wording stays quiet, and the same alert is not repeated within a cool-down (30 minutes for "Within a day", up to 3 days for the longest).

To switch it on:

1. Run `supabase/migrations/20261221190000_alerts.sql` in the Supabase SQL Editor.
2. Create a [Resend](https://resend.com) account, verify your sending domain, and create an API key. Until a domain is verified, Resend only delivers to your own address.
3. In Vercel, add `RESEND_API_KEY`, `ALERTS_FROM_EMAIL` (such as `Stockfolio <alerts@your-domain.com>`) and `CRON_SECRET` (any long random string), then redeploy.
4. Open `supabase/alerts-schedule.sql`, put in your site address and the same `CRON_SECRET`, and run it in the SQL Editor. Supabase then runs the job every minute while the market is open, so an email goes out within a few minutes of a price being hit or a direction changing. Directions change only when a candle closes: every 5 minutes for day trading, on the half hour for short and medium term, and after the close for long term.

Without step 4, `vercel.json` still runs the job once a day after the close (16:30 or 17:30 New York time), because Vercel's free plan allows no more than that. All emails then wait until that run.

**One email at a price the member picks.** These came with the earlier version too, and new ones are written in a plan. Run `supabase/migrations/20261222220000_price_alerts.sql` to switch it on. It uses the same job, sender and secret as above, checked every minute with step 4 done, and otherwise once a day, after the close (against that day's low). After the email it rests until they pick a price again.

**Reminders for buying in parts** use the same job (`supabase/migrations/20261223000000_buy_plans.sql`), for plans that are still running.

**Members' data.** The rules, and where they live:

- **Research is a separate yes** (`supabase/migrations/20261228100000_research_consent.sql`, `src/lib/privacy.ts`), off until a member turns it on under "Your data" on `/account`. The terms everyone must accept don't include it. Until the migration is run, nobody can take part.
- **Research numbers come only from `public.research_decisions()`** or a function like it. It counts members who said yes, uses only the buttons we offer (never written text, stocks, dates, prices or trades) and leaves out a line with fewer than 20 members. Nothing uses it yet. Never read `plan_log` for research in another way, and never treat a note as anonymous because the name is gone.
- **Deleting:** members download everything (`/account/data`) and delete their account themselves, after giving their password again (`src/lib/close-account.ts`). A new table with member data needs a reference to `auth.users` with `on delete cascade`, and a place in `TABLES` in `src/app/account/data/route.ts`. Only `public.agreements` stays.
- **Broker access** is encrypted before it is saved (`src/lib/brokers/seal.ts`), with a key the database does not have.
- **`/privacy`** tells members all this. Change it, and `PRIVACY_DAY`, together with whatever it describes. Moving to a Supabase plan that keeps backups for longer than 30 days would make it wrong.

**The weekly email.** Members can ask for one email every Saturday about the stocks they own: what needs a look, what changed since a week ago, and what is coming up in the next 7 days. It is off until they turn it on, on `/account` or `/portfolio`. Run `supabase/migrations/20261223100000_weekly_emails.sql` to switch it on. It needs the same sender and secret as above, but not step 4: `vercel.json` runs `/api/cron/weekly` on Saturday morning, and on Sunday for anyone not reached on Saturday. The content is worked out in `src/lib/alerts/week.ts` from the same rules as Portfolio and Events, and worded in `src/lib/alerts/week-email.ts`. `/api/portfolio/week` shows a signed-in member this week's email without sending it. One run handles as many members as fit in about 35 seconds; with many hundreds of members, call the job more often on weekends (nobody gets the same week twice).

**The free Sunday email for visitors.** One minute about stocks for people without an account, the same for everyone: one thing people say against our own tests, the big US economic reports of the week, and how our price ranges did. No share prices and no company names. It is off, and not offered on the home page, until you:

1. Run `supabase/migrations/20261231000000_visitor_emails.sql`.
2. Verify your own domain in Resend and send from it (`ALERTS_FROM_EMAIL`).
3. Add `VISITOR_EMAIL_ADDRESS` in Vercel, your postal address (a PO box is fine), and redeploy. US law wants one in emails like this.

`/admin#emails` says what is missing and sends you this week's email to look at. Signing up counts only after a click in a first email; stopping deletes the address. The claims and their figures are in `src/lib/visitor/claims.mjs`, one a week, and start again after the last one. `/api/cron/visitors` sends 60 emails each on Sunday, Monday and Tuesday, because Resend's free plan allows 100 a day, so the list holds 180 people. With a paid plan, raise the limits in `src/lib/visitor/run.ts`.

**No emails?** `/admin#emails` lists what is still missing and sends you a test email, with the mail service's own answer when it is refused.

To try a run yourself: `curl -H "Authorization: Bearer $CRON_SECRET" "https://YOUR-SITE/api/cron/alerts?force=1"` (`force=1` ignores market hours). It answers with how many alerts it checked and emailed.

### 5. Connect Robinhood and Schwab (optional)

Members can fill in **Do you own this stock?** from their Robinhood account instead of typing. The ways below are set up under **Robinhood** on `/account`, where the member picks which accounts to use, how often to update, and whether to bring in the price paid. Run `supabase/migrations/20261222000000_broker_connections.sql` first; until then members do not see the section.

A "Connect Robinhood" button on the site itself needs Robinhood's approval: its sign-in is reported to send people back only to a program on their own computer, or to websites it has approved.

**With a helper on the member's computer.** `public/stockfolio-helper.mjs` is one file with no dependencies that needs Node 20+. It signs in to Robinhood's Trading MCP server in the member's browser and can call only two tools, `get_accounts` and `get_equity_positions`. The sign-in stays in `~/.stockfolio-helper.json`, readable only by that user; account numbers are scrambled before anything is sent. Robinhood has no read-only sign-in, so the limit to reading is in the helper itself.

Only the admin sees the helper. Robinhood's pages do not say whether a company may give its members one, so get a written yes before setting `ROBINHOOD_HELPER_FOR_MEMBERS=true`.

**By uploading a report.** The member downloads their account activity (a CSV file) from Robinhood and picks it on `/account`. Run `supabase/migrations/20261222120000_broker_transactions.sql` to switch it on; it needs no keys. The file is read in the browser and only stock trades and those dividend share counts are sent, not bank transfers, amounts of dividends or options. Trades are kept with their dates (`broker_transactions`) and shown under the chart and as marks on it. Shares owned and the average price paid are worked out from them (`src/lib/brokers/trades.ts`): oldest shares sold first, splits applied (wash sales are not added, because Robinhood's average cost leaves them out too), and a stock that does not add up is left out with a note saying so. Dividend rows give the shares held on a date, which is how buys missing from the report are noticed. A new report replaces the days it covers, so overlapping reports are safe.

Robinhood lets people pick which shares to sell, and the report does not say which they were. After selling part of a stock, its average cost is therefore only an estimate (`broker_holdings.estimated`). Run `supabase/migrations/20261222210000_broker_averages.sql` to let members type in the average Robinhood shows on `/account`. It is kept with the share count and the day of the last uploaded trade, later trades count on top of it, and it also corrects the profit on shares already sold. If the share count for that day changes, or more is sold later, the member is asked again.

After an upload the member lands on `/portfolio`, which adds up everything they own (typed or imported) and shows the direction of each stock. It uses the same prices, rules and wording as Charts, for the holding time saved with their account ("My time frame", kept in the Supabase user metadata as `hold_for`, so it needs no migration). Time held and profit on sold stocks come only from an uploaded report.

**The picture follows the time frame** (`src/lib/chart-rules/outlook.js`). "Within a day" shows the past week and the next trading day, "Days to weeks" three months and the next month, "1 to 6 months" a year and the next three months, "6 months or more" five years and the next year. Every range uses the formula of the public scorecard, and `OUTLOOK_TEST` holds what tests on past prices showed for the day and the year. The day and the month need to know whether an earnings report is due; without that answer there is no range. It says how far a price may move, never which way. The percentage on the range is how often it held in those tests (`outlook.inside`); a tap opens the details. The dashed line shows where the price would be if it had moved like the S&P 500 since its high (`asMarket` in `decide.js`); its label opens that comparison. Both used to be tiles below the picture, and saved research records still hold them as points. The chart below starts with the same period (`showRole` in `chart-engine.js`) and keeps another one the member picks until the time frame changes. Periods with fewer than 8 candles are not offered. On the main view it also marks the good and warning signs of "Chart health" with numbers (`drawSigns` in `chart-engine.js`, `badges.js`): a finding in `engine.js` carries a `mark` with its candle and lines, and one without a place, such as the market, is only in the list below. Two dashed lines show the nearest prices where buyers and sellers stepped in before (`levels.js`); like the shapes, they explain and never count.

**SnapTrade, not in use for now.** The code is kept (`src/lib/brokers/snaptrade.ts`), stays out of the page until its keys are set, and nothing else depends on it. To use it, create a [SnapTrade](https://snaptrade.com) account with a **commercial** API key, add `SNAPTRADE_CLIENT_ID` and `SNAPTRADE_CONSUMER_KEY` in Vercel, and redeploy. The free plan covers 5 connections, and SnapTrade must approve the site before real members can connect.

**Schwab, for the owner's own account.** Uses Schwab's Trader API directly (`src/lib/brokers/schwab.ts`).

1. Run `supabase/migrations/20261224000000_schwab.sql` and then `supabase/migrations/20261225000000_sign_in_turns.sql`. On [developer.schwab.com](https://developer.schwab.com), request **Trader API - Individual** and create an app with the product **Accounts and Trading Production** and the callback URL `https://YOUR-DOMAIN/account/schwab`. It must match `NEXT_PUBLIC_SITE_URL` exactly. Changing the app later restarts Schwab's review.
2. When the app says **Ready For Use**, add `SCHWAB_APP_KEY` and `SCHWAB_APP_SECRET` in Vercel and redeploy.
3. Press **Connect Schwab** on `/account`. Schwab ends every sign-in after 7 days; the last saved holdings stay until you sign in again.

Only the admin sees it, because Schwab's key for individuals covers only the owner's account. Members need Schwab's approval of your company first. Schwab has no read-only sign-in, so the limit to reading is in the code. Refresh token rotation is supported: one update at a time uses the sign-in, and the new one is saved before anything else. The sign-in is saved encrypted with a key made from `SCHWAB_APP_SECRET`, and account numbers are scrambled apart from their last 3 digits.

How it fits together: imported holdings live in `broker_holdings`, apart from the typed answers in `holdings`. For a stock in the account, its share count and price win; the typed price is used if the account gives none, and the money to invest is always typed. Of the ways to bring in Robinhood only the one marked active counts; Schwab is added to it. Disconnecting deletes what was imported (and the member at SnapTrade) and leaves typed answers alone. The helper updates while it runs on the member's computer, and Schwab and SnapTrade when Portfolio or Charts is opened and from `/api/cron/holdings` before the daily alert job; an update that fails or looks incomplete never replaces the last good one.

### 6. Recommended before you invite real users

- **Email sender**: Supabase's built-in email is rate limited and meant for testing. Add your own SMTP (Resend, Postmark, SendGrid…) under **Authentication → Emails → SMTP Settings**.
- **Email templates** (optional, makes links work even when opened on another device or browser): under **Authentication → Emails → Templates**, change the link in each template to

  | Template | Link |
  | --- | --- |
  | Confirm signup | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/charts` |
  | Invite user | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password` |
  | Reset password | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/password` |

  The default templates also work; this just removes the same-browser requirement.
- **Invite-only**: turn off **New sign-ups** in `/admin`. Your invites still work.

## Run it on your computer

Needs Node 20+ and Docker (for a local Supabase).

```bash
npm install
npm run db:start            # starts Postgres, Auth and a test mailbox; applies the migration
cp .env.example .env.local  # then paste the URL, publishable and secret keys db:start printed
npm run dev                 # http://localhost:3000
```

Emails sent locally (confirmations, invites, resets) appear in the test mailbox at http://127.0.0.1:54324.

Other commands: `npm run lint`, `npm run typecheck`, `npm run build`, `npm run db:reset` (wipes local data and re-applies migrations).

## Project layout

```
data/prices/                 Price snapshot (rows: [date, open, high, low, close, volume]) and index.json
src/proxy.ts                 Session refresh and route protection
src/lib/auth.ts              getCurrentUser / requireUser / requireAdmin
src/lib/supabase/            Server, browser and admin (secret key) clients
src/app/(auth)/              Sign-up, login, password reset pages and their server actions
src/app/auth/confirm/        Handles links in Supabase emails
src/app/auth/accept/         Handles admin invite links (default template)
src/app/charts/              Members-only chart page
src/app/portfolio/           Everything a member owns, with the direction of each stock
src/app/api/portfolio/       Directions of owned stocks, and history from uploaded trades
src/lib/portfolio.ts         Totals and the layout of the portfolio map
src/lib/prices.ts            Candles and their caches, shared by charts and portfolio
src/components/charts/       Chart workstation (ported from the original prototype)
src/app/admin/               Admin area
src/app/api/prices/[symbol]/ Daily prices for signed-in users (Yahoo, else the snapshot)
src/app/api/bars/[symbol]/   Intraday candles from Yahoo
src/app/api/search/          Ticker and company-name search (US stocks and ETFs)
src/app/api/quotes/          Latest prices, with pre-market, after-hours and overnight
src/app/api/cron/alerts/     Scheduled alert job (needs CRON_SECRET)
src/app/api/cron/weekly/     The weekly email (needs CRON_SECRET)
src/app/api/cron/changes/    The morning email when something changed (needs CRON_SECRET)
src/app/api/cron/scorecard/  Saves and checks the price ranges on /scorecard (needs CRON_SECRET)
src/app/api/cron/plans/      Checks what members asked us to watch in their plans (needs CRON_SECRET)
src/app/api/cron/record/     Saves every reading and checks the older ones, for /admin/record (needs CRON_SECRET)
src/app/api/research/        Saved research records of one stock
src/app/api/cron/holdings/   Scheduled update of Schwab and SnapTrade holdings (needs CRON_SECRET)
src/app/api/helper/          What the Robinhood helper talks to
src/lib/brokers/             Schwab, SnapTrade, helper keys, checks on imported holdings
public/stockfolio-helper.mjs The helper members run on their own computer
src/lib/alerts/              When to check, when to email, the email itself
src/lib/session.ts           Pre-market and after-hours prices
src/lib/night.mjs            Overnight prices, 9 PM to 4 AM ET (tests/night.test.mjs)
src/lib/quotes.ts            Latest prices, shared by all members
src/lib/live-quotes.ts       Keeps the prices on a page current
src/lib/yahoo.ts             Yahoo Finance fetch helpers and caches
supabase/migrations/         Database schema: profiles, roles, watchlists, row level security
data-service/                Reads company figures from SEC filings for the coming company rating (Python, not used by the site yet)
```

Not investment advice.

## The film on the home page

`public/film/home.mp4` (voice, music, captions) is made by `scripts/home-film`. Companies and amounts in it are made up, except the share of
prices that ended inside our range. It must not name a price for the app, promise returns, say how our algorithms work, or say what to do with a stock.

`scenes.json` holds every scene: its seconds, its words, and the steps of the guide (`src/lib/guide.mjs`) that it `shows`. All other steps are
under `leftOut`, with a reason. `npm test` fails when a new feature is in neither, when the words changed but the film was not made again,
or when a figure in the film is out of date.

To change the film:

1. Edit the words and seconds in `scenes.json`, and the pictures of that scene in `film.html` (same name).
2. Look at a scene: `node scripts/home-film/render.mjs stills /tmp/film plan`
3. Make the film: `npm run build && bash scripts/home-film/make.sh /tmp/film` (a few minutes; the first run downloads the voice, about 350 MB)

On the page (`src/app/home/film.tsx`) it starts when it is scrolled into view, stops when it is scrolled away, and goes on from there for the rest of the
browser session. Browsers allow sound only after a click, a tap or a key, so until then it plays silently with captions. The page around it turns dark with
the scenes `night` and `plan`; when another scene gets a dark picture, add it to `FILM` in `src/app/page.tsx`.

It may be at most 90 seconds long, so a new scene usually replaces or shortens an old one. The still picture before it plays is `src/app/home/film.webp`.
