#!/bin/sh
# resolvectl as it is, but the reroute's first `resolvectl domain` fails (the second one: the first is whole-system mode's
# own at its start): the reroute is to be done again, not taken for finished. HALF is a file for the real one:
#   HALF=/tmp/resolvectl.real run.sh two B "-e LAG=100 -e DIRECT=1 -e WATCH=16" node /bench/two-roam.mjs /new/dist 4
if [ "$1" = domain ] && [ "$2" ]; then
  n=$(($(cat /tmp/domains 2>/dev/null || echo 0) + 1)); echo $n > /tmp/domains; chmod 666 /tmp/domains 2>/dev/null
  echo "$(date +%s.%N | cut -c1-14) $n: $*" >> /tmp/domains.log
  [ $n = 2 ] && { echo "Failed to set domain configuration: made up by half.sh" >&2; exit 1; }
fi
exec /usr/bin/resolvectl.real "$@"
