#!/bin/sh
find "$1" -name '.*' ! -path "$1" -prune -o -type f -print | while IFS= read -r f; do
  base=${f##*/}
  case $base in *.*) ext=${base##*.} ;; *) ext='(none)' ;; esac
  n=$(awk 'END { print NR }' "$f")
  printf '%s %s\n' "$ext" "$n"
done | awk '{ t[$1] += $2 } END { for (e in t) print e, t[e] }' | sort -k2,2nr -k1,1
