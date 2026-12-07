# TLV wire format

Each value is one byte of type, then a length, then the payload.

| Type | Python value | Payload |
| --- | --- | --- |
| `0x01` | `None` | empty |
| `0x02` | `bool` | one byte, `0x00` or `0x01` |
| `0x03` | `int` | signed, big-endian two's complement, in the fewest bytes that hold the value; `0` is one byte `0x00` |
| `0x04` | `str` | UTF-8 |
| `0x05` | `bytes` | the bytes |
| `0x06` | `list` | the encoded items, one after the other |
| `0x07` | `dict` with `str` keys | for each entry in key order (sorted by the key's UTF-8 bytes): the encoded key, then the encoded value |

The length is the payload length as a varint: 7 bits per byte, least significant group first, with the high bit set on every byte except the last.

`decode(data)` reads exactly one value from `bytes` and returns it. It raises `ValueError` for an unknown type, a truncated value, a bool byte other than 0 or 1, a dict key that is not a string, or bytes left over after the value. `encode` raises `TypeError` for any other Python type. `bool` is not `int`.
