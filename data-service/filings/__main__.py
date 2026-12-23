"""python -m filings refresh | market | pages | build   (see README.md)"""
import argparse
import datetime as dt

from .build import build, download_pages
from .companies import common_tickers
from .market import update
from .sec import Store


def main():
    parser = argparse.ArgumentParser(prog="filings", description=__doc__, fromfile_prefix_chars="@")
    parser.add_argument("step", choices=["refresh", "market", "pages", "build"])
    parser.add_argument("--store", default="store", help="folder for downloaded files")
    parser.add_argument("--out", default="datasets", help="folder for the datasets")
    parser.add_argument("--as-of", default=dt.date.today().isoformat(), help="use only filings of this day or earlier")
    parser.add_argument("--only", nargs="*", help="tickers, or @file with one ticker per line")
    options = parser.parse_args()
    store = Store(options.store)
    if options.step == "refresh":
        store.refresh()
    elif options.step == "market":
        update(store.folder / "market.json", options.only or [t for t, _, _ in common_tickers(store.listed()).values()])
    elif options.step == "pages":
        print(download_pages(store, options.as_of, options.only), "companies ready")
    else:
        print(build(store, options.out, options.as_of, options.only))


if __name__ == "__main__":
    main()
