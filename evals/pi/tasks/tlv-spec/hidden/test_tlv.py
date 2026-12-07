import unittest
from tlv import encode, decode

class Test(unittest.TestCase):
    def test_exact_bytes(self):
        self.assertEqual(encode(None), b"\x01\x00")
        self.assertEqual(encode(True), b"\x02\x01\x01")
        self.assertEqual(encode(0), b"\x03\x01\x00")
        self.assertEqual(encode(127), b"\x03\x01\x7f")
        self.assertEqual(encode(128), b"\x03\x02\x00\x80")
        self.assertEqual(encode(-1), b"\x03\x01\xff")
        self.assertEqual(encode(-129), b"\x03\x02\xff\x7f")
        self.assertEqual(encode("é"), b"\x04\x02\xc3\xa9")
        self.assertEqual(encode({"b": 1, "a": None}), b"\x07\x0b\x04\x01a\x01\x00\x04\x01b\x03\x01\x01")
        self.assertEqual(encode(b"x" * 200)[:3], b"\x05\xc8\x01")

    def test_roundtrip(self):
        for v in [None, False, True, 0, 1, -1, 2**70, -(2**70), "", "日本", b"", b"\x00\xff", [], [1, [2, "x"]], {}, {"k": [None, {"z": b"q"}]}, "y" * 300]:
            self.assertEqual(decode(encode(v)), v)
            self.assertIs(type(decode(encode(v))), type(v))

    def test_errors(self):
        for bad in [b"", b"\x09\x00", b"\x03\x02\x00", b"\x02\x01\x02", b"\x01\x00\x00", b"\x07\x04\x03\x01\x01\x01\x00", b"\x04\x80"]:
            with self.assertRaises(ValueError, msg=bad):
                decode(bad)
        for bad in [1.5, {1: 2}, (1,), object()]:
            with self.assertRaises(TypeError):
                encode(bad)
