import copy, json, tempfile, unittest
from app.config import load_config
from app.defaults import DEFAULTS
from app.merge import merge

def write(data):
    f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
    json.dump(data, f); f.close()
    return f.name

class Test(unittest.TestCase):
    def test_independent_loads(self):
        before = copy.deepcopy(DEFAULTS)
        a = load_config(write({"server": {"port": 9000, "tls": {"enabled": True}}, "features": {"beta": ["x"], "flags": {"a": 1}}}))
        b = load_config(write({"log_level": "debug"}))
        self.assertEqual(a["server"]["port"], 9000)
        self.assertTrue(a["server"]["tls"]["enabled"])
        self.assertEqual(b["server"]["port"], 8080)
        self.assertFalse(b["server"]["tls"]["enabled"])
        self.assertEqual(b["features"], {"beta": [], "flags": {}})
        self.assertEqual(DEFAULTS, before)

    def test_merge_does_not_mutate_inputs(self):
        base = {"a": {"b": [1]}}; over = {"a": {"b": [2], "c": {"d": 1}}}
        out = merge(base, over)
        self.assertEqual(out, {"a": {"b": [1, 2], "c": {"d": 1}}})
        self.assertEqual(base, {"a": {"b": [1]}})
        out["a"]["c"]["d"] = 5
        self.assertEqual(over, {"a": {"b": [2], "c": {"d": 1}}})
