#!/bin/sh
# stall.sh WHO AFTER FOR COMMAND…: COMMAND, and WHO (a pattern of its command line) stopped for FOR seconds, AFTER seconds from now
who=$1 after=$2 for=$3; shift 3
(sleep $after; p=$(pgrep -f "$who" | head -1); echo "stopping $p ($who)"; kill -STOP $p; sleep $for; kill -CONT $p) &
exec "$@"
