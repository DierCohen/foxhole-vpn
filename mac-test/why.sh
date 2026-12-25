#!/bin/bash
# why.sh KIND SECONDS: roam.mjs on the build with time stamps (why.py), and what macOS's own resolver says of it
rm -f /tmp/fx-why.log; touch /tmp/fx-why.log; chmod 666 /tmp/fx-why.log; t0=$(date '+%Y-%m-%d %H:%M:%S')
WHY=1 STRICT=1 WATCH=13 mac-test/trip.sh 85 $RUN mac-test/roam.mjs "$RUNNER_TEMP/why/dist" $1 $2 > one.txt 2>&1
grep -vE "^  \| .*tun2socks: \[info\]|RTM_" one.txt
echo "-- mDNSResponder"; sudo log show --start "$t0" --style compact --info --debug --predicate 'process == "mDNSResponder"' 2>/dev/null > mdns.txt; wc -l mdns.txt
grep -E "SIGHUP|enaliz|unanswered|No DNS|no DNS|esponsive|suppress|Suppress|DNS server|DNSServer" mdns.txt | cut -c1-230 | awk '{k=$0; sub(/^[^ ]+ [^ ]+ /,"",k); if (n[k]++ < 3) print}' | head -70
