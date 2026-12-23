"""Prices and share splits, from Yahoo's chart data. Kept on this machine only, never published."""
import datetime as dt
import json
import time
import urllib.parse
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?period1=1420070400&period2={}&interval=1mo&events=split"
COMMON_RATIOS = (1.2, 1.25, 4 / 3, 1.5, 2.5)


def read(ticker, tries=3):
    """{"price", "splits": [[day, shares now per share before], ...]} or None."""
    url = CHART.format(urllib.parse.quote(ticker), int(time.time()))
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            found = json.load(urllib.request.urlopen(request, timeout=25))["chart"]["result"][0]
            splits = (found.get("events") or {}).get("splits", {}).values()
            iso = lambda seconds: dt.datetime.fromtimestamp(seconds, dt.timezone.utc).date().isoformat()
            return {
                "price": found["meta"].get("regularMarketPrice"),
                "splits": sorted([iso(s["date"]), s["numerator"] / s["denominator"]] for s in splits if s["denominator"]),
            }
        except urllib.error.HTTPError as problem:
            if problem.code in (400, 404):  # no such ticker
                return None
            time.sleep(1 + 3 * attempt)
        except (OSError, ValueError, KeyError, TypeError):
            time.sleep(1 + 3 * attempt)
    return None


def update(path, tickers, batch=200):
    """Adds the tickers to a saved file. Saved after every batch, so a stopped run goes on where it was."""
    saved = json.loads(path.read_text()) if path.exists() else {}
    with ThreadPoolExecutor(8) as pool:
        for start in range(0, len(tickers), batch):
            part = tickers[start:start + batch]
            saved.update(zip(part, pool.map(read, part)))
            path.write_text(json.dumps(saved))
    return saved


def is_split(ratio):
    """Yahoo also lists the price adjustment of a spin-off (1.243, say) as a split. The share count does not change then."""
    if ratio <= 0:
        return False
    size = ratio if ratio >= 1 else 1 / ratio
    return size > 1.5 and abs(size - round(size)) < 0.002 or any(abs(size - r) < 0.002 for r in COMMON_RATIOS)


def split_factor(splits, filed, until):
    """What a share count from a filing has to be multiplied by to be in shares of a later day."""
    factor = 1.0
    for on, ratio in splits:
        if filed < on <= until and is_split(ratio):
            factor *= ratio
    return factor
