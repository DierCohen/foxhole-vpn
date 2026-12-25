#!/bin/sh
# stall.sh WHO AFTER FOR COMMAND…: COMMAND, and WHO (a pattern of its command line) frozen for FOR seconds, AFTER seconds from
# now: what a starved computer looks like in the test's report. With an init, as process 1 can't be frozen:
#   run.sh mac B "--init -e LAG=100 -e STRICT=1 -e WATCH=14" /bench/stall.sh "^node .*roam.mjs" 20 1.4 node --import /bench/as-mac.mjs /mt/roam.mjs /new/dist same 4
# For less processor all along: "--cpus 0.5".
who=$1 after=$2 for=$3; shift 3
(sleep $after; p=$(pgrep -f "$who" | head -1); echo "stopping $p ($who)"; kill -STOP $p; sleep $for; kill -CONT $p) &
exec "$@"
