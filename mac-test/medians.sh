#!/bin/bash
# medians.sh FILE: of live.mjs time's lines, each after "base" or "new"
for v in base new; do for k in routes verify total stop; do
  grep "^$v" "$1" | sed "s/.*$k *\([0-9]*\).*/\1/" | sort -n | awk -v n="$v $k" '{a[NR]=$1} END {printf "%-12s median %5d ms (%d to %d) of %d\n", n, a[int((NR+1)/2)], a[1], a[NR], NR}'
done; done
