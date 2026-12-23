"""Finds sums that mix two versions of a company.

When a company sells or splits off a business, later reports show earlier periods again without it. Twelve months are
last year + part of this year - the same part of last year. When the last part was shown again and the year was not,
the sum still holds the sold business in one piece and not in the other. Every amount is right and the sum is wrong,
so comparing amounts with printed pages does not find it.
"""
ENOUGH = 0.02  # of the year; smaller changes are left alone
SAME = 0.01


def _change(first, later):
    return (later - first) / abs(first) if first else 0.0


def _alike(a, b):
    """Two changes in the same direction and of about the same size."""
    return a * b > 0 and 0.5 <= a / b <= 2


def _pieces(figure):
    """{label: (year, newest part, same part a year earlier)} of the sums in a figure."""
    found = {}
    for label in {fact.label for _, fact in figure.parts}:
        parts = [(times, fact) for times, fact in figure.parts if fact.label == label and fact.start]
        years = [(times, fact) for times, fact in parts if fact.end - fact.start > 340]
        if len(parts) != 3 or len(years) != 1:
            continue
        sign, year = years[0]
        newer = [fact for times, fact in parts if fact is not year and times * sign > 0]
        before = [fact for times, fact in parts if fact is not year and times * sign < 0]
        if len(newer) == len(before) == 1:
            found[label] = (year, newer[0], before[0])
    return found


def _on_one_basis(facts, year, before, first):
    """Whether the last annual report already showed the company the way the newest report does."""
    history = facts.history(year.label, year.unit)
    change = _change(first, before.value)
    # the same start of last year, for a shorter time, in the first report after the annual one
    shorter = []
    for (start, end), rows in history.items():
        after = [value for filed, value in rows if filed > year.filed]
        if start == before.start and end < before.end and rows[0][0] < year.filed and after:
            shorter.append((end, _change(rows[0][1], after[0])))
    if shorter:
        then = max(shorter)[1]
        if abs(then) < SAME or abs(change) > 0.1 and not _alike(then, change):
            return False  # shown the old way after the annual report, so the change came later
    # what is left for the rest of last year has to look like the part before it
    days, rest = before.end - before.start, year.end - before.end
    if rest < 20:
        return False
    odd = lambda part: abs((year.value - part) / rest - part / days) / (abs(part) / days or 1)
    # the year before last in the annual report, against what was reported a year earlier
    known = False
    for (start, end), rows in history.items():
        again = [value for filed, value in rows if filed == year.filed]
        if abs(start - (year.start - 365)) <= 10 and abs(end - (year.end - 365)) <= 10 and rows[0][0] < year.filed and again:
            known = known or _alike(_change(rows[0][1], again[0]), change)
    return odd(before.value) < max(odd(first), 0.5) if known else odd(before.value) < min(odd(first), 1)


def basis(facts, figure):
    """None when nothing in the figure was shown again differently, else whether its pieces fit together."""
    verdicts = []
    for year, newer, before in _pieces(figure).values():
        first_filed, first = facts.history(before.label, before.unit)[(before.start, before.end)][0]
        newer_first = facts.history(newer.label, newer.unit)[(newer.start, newer.end)][0][1]
        if abs(newer.value - newer_first) > ENOUGH * abs(year.value):
            verdicts.append(False)  # an older period of which a later report shows only this part anew
        elif first_filed < year.filed < before.filed and abs(before.value - first) > ENOUGH * abs(year.value):
            verdicts.append(_on_one_basis(facts, year, before, first))
    return all(verdicts) if verdicts else None


def shown_anew(facts, labels, since, limit=0.05):
    """Whether a period after a day was later shown with clearly different amounts, as after a sold business."""
    for label in labels:
        for (_, end), rows in facts.history(label).items():
            if end > since and rows[0][1] and abs(_change(rows[0][1], rows[-1][1])) > limit:
                return True
    return False
