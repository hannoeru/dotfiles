import csv
from decimal import Decimal

def summarize(path):
    totals, names = {}, {}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            amount = (row["amount"] or "").strip()
            if not amount:
                continue
            name = row["category"].strip()
            key = name.lower()
            names.setdefault(key, name)
            totals[key] = totals.get(key, Decimal(0)) + Decimal(amount.replace(",", ""))
    rows = [(names[k], v.quantize(Decimal("0.01"))) for k, v in totals.items()]
    return sorted(rows, key=lambda r: (-r[1], r[0]))
