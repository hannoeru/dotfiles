import unittest
from textstats.words import top_words, word_counts

class Test(unittest.TestCase):
    def test_case_insensitive(self):
        self.assertEqual(word_counts("The the THE cat"), {"the": 3, "cat": 1})

    def test_top(self):
        self.assertEqual(top_words("b a b c b a", 2), ["b", "a"])
