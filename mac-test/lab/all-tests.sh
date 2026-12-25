#!/bin/bash
# Both suites on one build, 6 at a time; those with fixed ports each on a loopback of its own (unshare), but gui/hubkeep, which needs the network
S=${1:?all-tests.sh DIR, for the logs}; R=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); mkdir -p $S/t
one() { local d=${1%%/*} n=${1#*/} t0=$(date +%s%N) c; [ $d = core ] && c="cd $R && exec node test/$n.test.mjs" || c="cd $R/gui && exec node $n.test.mjs"
  case $1 in core/devicelogin|core/fxalogin|core/share|core/tvpair|gui/accounts|gui/guest) unshare -Urn sh -c "ip link set lo up; $c";; *) sh -c "$c";; esac > $S/t/$d-$n.log 2>&1; local r=$?
  printf '%s %-22s %6d ms\n' "$([ $r = 0 ] && echo ok || echo FAIL)" $1 $(( ($(date +%s%N)-t0)/1000000 )); }
export -f one; export S R
( (cd $R && node -p 'require("./package.json").scripts.test.match(/test\/\w+(?=\.test)/g).map(s=>"core/"+s.slice(5)).join("\n")'; cd $R/gui && node -p 'require("./package.json").scripts.test.match(/\w+(?=\.test\.mjs)/g).map(s=>"gui/"+s).join("\n")') ) | xargs -P 7 -I{} bash -c 'one {}'
