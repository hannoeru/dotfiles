import ast
import sys

tree = ast.parse(open(sys.argv[1]).read())
bad = [
    node.lineno
    for node in ast.walk(tree)
    if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {"eval", "exec"})
    or (isinstance(node, ast.Import) and any(a.name == "ast" for a in node.names))
    or (isinstance(node, ast.ImportFrom) and node.module == "ast")
]
if bad:
    sys.exit(f"forbidden eval, exec, or ast on lines {bad}")
