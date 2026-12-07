import os, tempfile, unittest
from decimal import Decimal
from report import summarize

def write(text):
    f = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
    f.write(text); f.close()
    return f.name

class Test(unittest.TestCase):
    def test_full(self):
        p = write('amount,category,date\n"1,200.00","Rent, monthly",2026-01-01\n12.5, food ,2026-01-02\n-2.50,FOOD,2026-01-03\n,Food,2026-01-04\n"3","Say ""hi""",2026-01-05\n10.00,Books,x\n')
        self.assertEqual(summarize(p), [("Rent, monthly", Decimal("1200.00")), ("Books", Decimal("10.00")), ("food", Decimal("10.00")), ('Say "hi"', Decimal("3.00"))])
        os.unlink(p)

    def test_types(self):
        p = write("date,category,amount\nx,A,1\n")
        [(name, total)] = summarize(p)
        self.assertIsInstance(total, Decimal)
        self.assertEqual(str(total), "1.00")
