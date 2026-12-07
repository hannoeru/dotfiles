import json
from app.defaults import DEFAULTS
from app.merge import merge

def load_config(path):
    with open(path) as f:
        return merge(DEFAULTS, json.load(f))
