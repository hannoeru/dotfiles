import re

class ExprError(Exception):
    def __init__(self, message, column):
        super().__init__(f"{message} at column {column}")
        self.column = column

TOKEN = re.compile(r"\s*(?:(\d+\.\d*|\.\d+|\d+)|([A-Za-z_]\w*)|(==|!=|<=|>=|[-+*/%^()<>?:,]))")
FUNCS = {"min": (1, None, min), "max": (1, None, max), "abs": (1, 1, abs)}
COMPARE = {"==": lambda a, b: a == b, "!=": lambda a, b: a != b, "<": lambda a, b: a < b, "<=": lambda a, b: a <= b, ">": lambda a, b: a > b, ">=": lambda a, b: a >= b}

def tokenize(src):
    out, i = [], 0
    while True:
        while i < len(src) and src[i].isspace():
            i += 1
        if i >= len(src):
            out.append(("end", None, len(src) + 1)); return out
        m = TOKEN.match(src, i)
        if not m or m.start(m.lastindex) != i:
            raise ExprError("unexpected character", i + 1)
        num, name, op = m.groups()
        if num:
            out.append(("num", float(num) if "." in num else int(num), i + 1))
        elif name:
            out.append(("name", name, i + 1))
        else:
            out.append(("op", op, i + 1))
        i = m.end()

def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)

class Parser:
    def __init__(self, src, variables):
        self.t, self.i, self.vars = tokenize(src), 0, variables or {}

    def peek(self):
        return self.t[self.i]

    def take(self):
        tok = self.t[self.i]; self.i += 1; return tok

    def expect(self, op):
        tok = self.take()
        if tok[:2] != ("op", op):
            raise ExprError(f"expected {op}", tok[2])
        return tok

    def is_op(self, *ops):
        k, v, _ = self.peek()
        return (k == "op" and v in ops) or (k == "name" and v in ops)

    # each parse_* returns a thunk so short-circuit can skip evaluation
    def parse(self):
        node = self.ternary()
        k, v, c = self.peek()
        if k != "end":
            raise ExprError("unexpected token", c)
        return node()

    def ternary(self):
        cond = self.orx()
        if self.is_op("?"):
            col = self.take()[2]
            a = self.ternary(); self.expect(":"); b = self.ternary()
            def run():
                c = cond()
                if not isinstance(c, bool):
                    raise ExprError("condition must be boolean", col)
                return a() if c else b()
            return run
        return cond

    def logical(self, word, sub, short):
        left = sub()
        while self.is_op(word):
            col = self.take()[2]
            right = sub()
            def run(left=left, right=right, col=col):
                a = left()
                if not isinstance(a, bool):
                    raise ExprError("boolean expected", col)
                if a == short:
                    return a
                b = right()
                if not isinstance(b, bool):
                    raise ExprError("boolean expected", col)
                return b
            left = run
        return left

    def orx(self):
        return self.logical("or", self.andx, True)

    def andx(self):
        return self.logical("and", self.notx, False)

    def notx(self):
        if self.is_op("not"):
            col = self.take()[2]
            inner = self.notx()
            def run():
                v = inner()
                if not isinstance(v, bool):
                    raise ExprError("boolean expected", col)
                return not v
            return run
        return self.compare()

    def compare(self):
        left = self.additive()
        if self.is_op(*COMPARE):
            _, op, col = self.take()
            right = self.additive()
            if self.is_op(*COMPARE):
                raise ExprError("chained comparison", self.peek()[2])
            def run():
                a, b = left(), right()
                if op in ("<", "<=", ">", ">=") and not (is_num(a) and is_num(b)):
                    raise ExprError("numbers expected", col)
                return COMPARE[op](a, b)
            return run
        return left

    def binary(self, ops, sub, apply):
        left = sub()
        while self.is_op(*ops):
            _, op, col = self.take()
            right = sub()
            def run(left=left, right=right, op=op, col=col):
                a, b = left(), right()
                if not (is_num(a) and is_num(b)):
                    raise ExprError("numbers expected", col)
                return apply(op, a, b, col)
            left = run
        return left

    def additive(self):
        return self.binary(("+", "-"), self.multiplicative, lambda op, a, b, c: a + b if op == "+" else a - b)

    def multiplicative(self):
        def apply(op, a, b, col):
            if op == "*":
                return a * b
            if b == 0:
                raise ExprError("division by zero", col)
            return a / b if op == "/" else a % b
        return self.binary(("*", "/", "%"), self.unary, apply)

    def unary(self):
        if self.is_op("-", "+"):
            _, op, col = self.take()
            inner = self.unary()
            def run():
                v = inner()
                if not is_num(v):
                    raise ExprError("number expected", col)
                return -v if op == "-" else v
            return run
        return self.power()

    def power(self):
        base = self.primary()
        if self.is_op("^"):
            col = self.take()[2]
            exp = self.unary()
            def run():
                a, b = base(), exp()
                if not (is_num(a) and is_num(b)):
                    raise ExprError("numbers expected", col)
                return a ** b
            return run
        return base

    def primary(self):
        k, v, col = self.take()
        if k == "num":
            return lambda: v
        if k == "op" and v == "(":
            inner = self.ternary(); self.expect(")"); return inner
        if k == "name":
            if v in ("true", "false"):
                return lambda: v == "true"
            if v in FUNCS and self.is_op("("):
                self.take(); args = []
                if not self.is_op(")"):
                    args.append(self.ternary())
                    while self.is_op(","):
                        self.take(); args.append(self.ternary())
                self.expect(")")
                lo, hi, fn = FUNCS[v]
                if len(args) < lo or (hi is not None and len(args) > hi):
                    raise ExprError("wrong number of arguments", col)
                def run():
                    vals = [a() for a in args]
                    if not all(is_num(x) for x in vals):
                        raise ExprError("numbers expected", col)
                    return fn(*vals)
                return run
            if v in self.vars:
                return lambda: self.vars[v]
            def missing():
                raise ExprError(f"unknown name {v}", col)
            return missing
        raise ExprError("unexpected token", col)

def evaluate(source, variables=None):
    return Parser(source, variables).parse()
