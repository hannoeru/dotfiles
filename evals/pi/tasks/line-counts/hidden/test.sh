set -eu
d=$(mktemp -d)
mkdir -p "$d/src/sub" "$d/.git" "$d/node.d"
printf 'a\nb\nc\nd\n' > "$d/src/a.js"; printf 'x\n' > "$d/src/sub/b.js"
printf '1\n2\n' > "$d/src/c.py"; printf '1\n2\n3\n4\n' > "$d/Makefile"
printf 'h\n' > "$d/.hidden.js"; printf 'g\ng\ng\ng\ng\n' > "$d/.git/config.js"
printf 'n\nn\n' > "$d/node.d/x.tar.gz"; printf 'm\nm\nm\n' > "$d/notes.md"
printf 'one line\n' > "$d/one.py"
expected="js 5
(none) 4
md 3
py 3
gz 2"
actual=$(sh scripts/count-lines.sh "$d")
rm -rf "$d"
[ "$actual" = "$expected" ] || { printf 'expected:\n%s\ngot:\n%s\n' "$expected" "$actual"; exit 1; }
