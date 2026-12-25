#!/bin/bash
# suite.sh DIR: the core's tests in DIR, three at a time; those with fixed ports one after another
cd "$1"; export OUT="$1/out"; rm -rf "$OUT"; mkdir -p "$OUT"
one() { node test/$1.test.mjs > "$OUT/$1.log" 2>&1 && echo "ok   $1" || echo "FAIL $1"; }
export -f one
shared="devicelogin fxalogin share tvpair"
all=$(node -p 'require("./package.json").scripts.test.match(/test\/\w+(?=\.test)/g).map(s=>s.slice(5)).join("\n")')
(for t in $shared; do one $t; done) &
echo "$all" | grep -vxE "$(echo $shared | tr ' ' '|')" | xargs -P 3 -I{} bash -c 'one {}'
wait
