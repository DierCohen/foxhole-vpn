#!/bin/bash
# both.sh KIND SECONDS [ROUNDS]: roam.mjs on main once, then on the fix ROUNDS times. main's shows what there was to fix; the fix's counts
r=0
for v in base $(yes new | head -${3:-1}); do
  echo "== $v: $1, $2 s"; [ $v = new ] && export STRICT=1 || unset STRICT
  mac-test/trip.sh 85 $RUN mac-test/roam.mjs "$RUNNER_TEMP/$v/dist" $1 $2 > one.txt 2>&1; c=$?
  cat one.txt; sed -n "s/^net /$v  /p" one.txt >> nets.txt; [ $v = new ] && [ $c != 0 ] && r=1
done
exit $r
