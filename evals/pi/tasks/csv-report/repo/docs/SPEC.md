# summarize(path)

`path` is a UTF-8 CSV file with a header row. The columns are `date`, `category`, `amount`, in any order.

- Fields can be quoted with double quotes. A quoted field can contain commas, and `""` inside quotes is one double quote.
- `amount` can have thousands separators (`1,234.50`) and an optional leading `-`.
- Category names are compared after trimming spaces and ignoring case. Report each category by its first spelling in the file, trimmed.
- Skip rows whose `amount` is empty.

Return a list of `(category, total)` tuples. `total` is a `decimal.Decimal` with 2 decimal places. Sort by total, largest first, then by category name.
