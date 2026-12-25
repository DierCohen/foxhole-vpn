#!/bin/bash
# trip.sh SECONDS COMMAND…: a command that takes the network away. It's ended after that long; then, whatever became of it,
# the network's brought home (on, by DHCP), with the runner's own routes, and it says whether all's as it should be
here=$(cd "$(dirname "$0")" && pwd)
# should anything here hang: the kill switch off, the network on
(sleep $(($1 + 60)) && { echo "FAIL still not back"; sudo pfctl -a com.apple/foxhole -F all; sudo networksetup -setdhcp Ethernet; sudo networksetup -setnetworkserviceenabled Ethernet on; sudo pkill -f utun12[3]; sleep 3; "$here/keep-runner.sh" again; }) 2>&1 & dog=$!
over() { pkill -P $dog 2>/dev/null; kill $dog 2>/dev/null; wait $dog 2>/dev/null; exit $1; }
perl -e 'alarm shift; exec @ARGV or die "exec: $!"' "$@"; r=$?
[ $r = 142 ] && echo "FAIL out of time"
sudo ifconfig en0 up
networksetup -getinfo Ethernet | grep -q '^DHCP' || sudo networksetup -setdhcp Ethernet
networksetup -listallnetworkservices | grep -q '^\*Ethernet' && sudo networksetup -setnetworkserviceenabled Ethernet on
for i in $(seq 100); do netstat -rn -f inet | awk '$1=="default" && $2 ~ /^192/ {f=1} END {exit !f}' && break; sleep 0.3; done
"$here/keep-runner.sh" again
for i in 1 2 3 4 5 6 7 8; do [ -z "$(ifconfig utun123 2>/dev/null)" ] && curl -s -m 5 -o /dev/null https://api.github.com && over $r; sleep 1; done
echo "FAIL the network isn't back:"; netstat -rn -f inet | head -24; networksetup -getinfo Ethernet; networksetup -getdnsservers Ethernet; ps -axo user,args | grep -E '[t]un2socks|[f]oxhole-dns' | cut -c1-120
sudo node "$RUNNER_TEMP/new/dist/cli.js" restore; over 1
