#!/bin/bash
# core.sh NEW BASE: the core's tests on the new build. One that fails is tried on the old build the same way, then three
# times by itself on both: a failure of the change's is one the old build doesn't have
here=$(cd "$(dirname "$0")" && pwd); r=0
$here/suite.sh "$1" > new.txt; echo "new:  $(grep -c '^ok' new.txt) ok, $(grep -c '^FAIL' new.txt) failed"
failed=$(awk '/^FAIL/{print $2}' new.txt); [ -z "$failed" ] && exit 0
$here/suite.sh "$2" > base.txt; echo "base: $(grep -c '^ok' base.txt) ok, $(grep -c '^FAIL' base.txt) failed"
alone() { n=0; for i in 1 2 3; do (cd "$1" && node test/$2.test.mjs >/dev/null 2>&1) && n=$((n+1)); done; echo $n; }
for t in $failed; do
  echo "== $t"; grep -vE "Warning|trace-warnings" "$1/out/$t.log" | head -14
  n=$(alone "$1" $t); b=$(alone "$2" $t); with=$(grep -q "^FAIL $t$" base.txt && echo failed || echo passed)
  said="by itself: new $n of 3, base $b of 3; with the others: new failed, base $with"
  if [ $n -lt $b ] || { [ $n = 3 ] && [ $with = passed ]; }; then echo "FAIL $t  $said"; r=1; else echo "same $t  $said"; fi
done
exit $r
