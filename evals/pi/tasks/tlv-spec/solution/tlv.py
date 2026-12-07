def _varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)

def _int_bytes(n):
    size = 1
    while not -(1 << (8 * size - 1)) <= n < (1 << (8 * size - 1)):
        size += 1
    return n.to_bytes(size, "big", signed=True)

def encode(v):
    if v is None:
        t, p = 1, b""
    elif isinstance(v, bool):
        t, p = 2, bytes([v])
    elif isinstance(v, int):
        t, p = 3, _int_bytes(v)
    elif isinstance(v, str):
        t, p = 4, v.encode()
    elif isinstance(v, bytes):
        t, p = 5, v
    elif isinstance(v, list):
        t, p = 6, b"".join(encode(x) for x in v)
    elif isinstance(v, dict):
        if not all(isinstance(k, str) for k in v):
            raise TypeError("dict keys must be str")
        t, p = 7, b"".join(encode(k) + encode(v[k]) for k in sorted(v, key=lambda k: k.encode()))
    else:
        raise TypeError(type(v).__name__)
    return bytes([t]) + _varint(len(p)) + p

def _read(data, i):
    if i >= len(data):
        raise ValueError("truncated")
    t = data[i]; i += 1
    n = shift = 0
    while True:
        if i >= len(data):
            raise ValueError("truncated length")
        b = data[i]; i += 1
        n |= (b & 0x7F) << shift; shift += 7
        if not b & 0x80:
            break
    end = i + n
    if end > len(data):
        raise ValueError("truncated payload")
    p = data[i:end]
    if t == 1:
        if n:
            raise ValueError("bad null")
        return None, end
    if t == 2:
        if p not in (b"\x00", b"\x01"):
            raise ValueError("bad bool")
        return p == b"\x01", end
    if t == 3:
        if not n:
            raise ValueError("empty int")
        return int.from_bytes(p, "big", signed=True), end
    if t == 4:
        return p.decode(), end
    if t == 5:
        return bytes(p), end
    if t in (6, 7):
        items, j = [], i
        while j < end:
            x, j = _read(data[:end], j)
            items.append(x)
        if t == 6:
            return items, end
        if len(items) % 2 or not all(isinstance(k, str) for k in items[::2]):
            raise ValueError("bad dict")
        return dict(zip(items[::2], items[1::2])), end
    raise ValueError(f"unknown type {t}")

def decode(data):
    v, i = _read(bytes(data), 0)
    if i != len(data):
        raise ValueError("trailing bytes")
    return v
