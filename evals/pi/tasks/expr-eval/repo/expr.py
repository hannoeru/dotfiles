class ExprError(Exception):
    """Raised for any invalid expression. `column` is the 1-based position of the problem."""

    def __init__(self, message, column):
        super().__init__(f"{message} at column {column}")
        self.column = column


def evaluate(source, variables=None):
    raise NotImplementedError
