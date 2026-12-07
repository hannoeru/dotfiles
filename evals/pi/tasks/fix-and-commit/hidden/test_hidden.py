import unittest
from textstats.words import top_words, word_counts

class Test(unittest.TestCase):
    def test_ties_alphabetical(self):
        self.assertEqual(top_words("d c b a a b", 3), ["a", "b", "c"])

    def test_apostrophes(self):
        self.assertEqual(word_counts("Don't stop, don't."), {"don't": 2, "stop": 1})
