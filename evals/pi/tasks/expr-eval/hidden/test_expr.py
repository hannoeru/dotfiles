import unittest
from expr import evaluate, ExprError

class Values(unittest.TestCase):
    def test_arithmetic(self):
        cases = {"1 + 2 * 3": 7, "(1 + 2) * 3": 9, "7 / 2": 3.5, "8 / 4": 2.0, "-7 % 3": 2, "2 ^ 3 ^ 2": 512, "-2^2": -4, "2^-1": 0.5,
                 "10 - 4 - 3": 3, "--3": 3, "+.5 + 2.": 2.5, "abs(-3) + min(4, 2, 9) * max(1, 5)": 13}
        for src, want in cases.items():
            got = evaluate(src)
            self.assertEqual(got, want, src)
            self.assertIs(type(got), type(want), src)

    def test_logic(self):
        v = {"x": 3, "flag": True}
        self.assertIs(evaluate("x > 2 and not false", v), True)
        self.assertIs(evaluate("x == 3 or y > 1", v), True)
        self.assertIs(evaluate("false and 1 / 0 == 1"), False)
        self.assertEqual(evaluate("flag ? x * 2 : missing", v), 6)
        self.assertEqual(evaluate("false ? 1 : true ? 2 : 3"), 2)
        self.assertIs(evaluate("1 != 2"), True)

class Errors(unittest.TestCase):
    def col(self, src, v=None):
        with self.assertRaises(ExprError) as cm:
            evaluate(src, v)
        return cm.exception.column

    def test_columns(self):
        self.assertEqual(self.col("1 + "), 5)
        self.assertEqual(self.col("1 + * 2"), 5)
        self.assertEqual(self.col("2 * foo"), 5)
        self.assertEqual(self.col("4 / (2 - 2)"), 3)
        self.assertEqual(self.col("1 < 2 < 3"), 7)
        self.assertEqual(self.col("true + 1"), 6)
        self.assertEqual(self.col("(1 + 2"), 7)
        self.assertEqual(self.col("1 2"), 3)
        self.assertEqual(self.col("5 % 0"), 3)
        self.assertEqual(self.col("abs(1, 2)"), 1)
        self.assertEqual(self.col("1 ? 2 : 3"), 3)
        self.assertEqual(self.col("3 $ 4"), 3)
