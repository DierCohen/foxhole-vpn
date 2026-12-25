#!/bin/bash
# both.sh KIND SECONDS [ROUNDS]: roam.mjs on the fix ROUNDS times, which counts, then on main once, which shows what there
# was to fix. main last: offline it makes hundreds of connections a second, and the Mac would soon be at the same ports again
r=0
for v in $(yes new | head -${3:-1}) base; do
  echo "== $v: $1, $2 s"; [ $v = new ] && export STRICT=1 || unset STRICT
  mac-test/trip.sh 85 $RUN mac-test/roam.mjs "$RUNNER_TEMP/$v/dist" $1 $2 > one.txt 2>&1; c=$?
  cat one.txt; sed -n "s/^net /$v  /p" one.txt >> nets.txt; [ $v = new ] && [ $c != 0 ] && r=1
done
exit $r
