"""python3 -m rating --data datasets --out ratings"""
import argparse
import datetime as dt

from .write import write

parser = argparse.ArgumentParser(prog="rating", description="Letters A to E from the data service's datasets.")
parser.add_argument("--data", default="datasets", help="folder written by `python3 -m filings build`")
parser.add_argument("--before", help="datasets of an older day, to show how letters changed")
parser.add_argument("--out", default="ratings")
parser.add_argument("--as-of", default=dt.date.today().isoformat())
options = parser.parse_args()
print(write(options.data, options.out, options.as_of, options.before))
