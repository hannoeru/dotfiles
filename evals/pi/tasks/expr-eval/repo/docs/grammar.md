# Expression language

`evaluate(source, variables)` returns the value of one expression. `variables` maps names to numbers or booleans.

## Values

- Numbers: integers (`12`) and decimals (`1.5`, `.5`, `2.`). Integer results stay `int`; `/` always returns `float`.
- Booleans: `true`, `false`.
- Names: letters, digits, and `_`, not starting with a digit. A name that is not in `variables` and not a function is an error.

## Operators, lowest precedence first

| Level | Operators | Associativity |
| --- | --- | --- |
| 1 | `c ? a : b` | right |
| 2 | `or` | left |
| 3 | `and` | left |
| 4 | `not` (prefix) | — |
| 5 | `==` `!=` `<` `<=` `>` `>=` | non-associative: `a < b < c` is an error |
| 6 | `+` `-` | left |
| 7 | `*` `/` `%` | left |
| 8 | `-` `+` (prefix) | — |
| 9 | `^` (power) | right; binds tighter than prefix minus, so `-2^2` is `-4` and `2^-1` is `0.5` |

- `and`, `or`, and `? :` short-circuit: the operand that is not needed is not evaluated, so its errors do not happen.
- `and`/`or`/`not`/`? :` need booleans. Arithmetic needs numbers; `true + 1` is an error.
- `%` follows Python's sign rules. Division or `%` by zero is an error.

## Functions

`min(...)`, `max(...)` with at least one argument, and `abs(x)`. A call with the wrong number of arguments is an error.

## Errors

Raise `ExprError` with the 1-based column of the token where the problem is: the unexpected token, the unknown name, the operator that divides by zero, the operator with a wrong operand type, the second comparison operator, or, for a call with the wrong number of arguments, the function name. At the end of input, the column is one past the last character.
