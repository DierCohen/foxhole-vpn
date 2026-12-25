#!/bin/bash
# try.sh SECONDS COMMAND…: ends it after that long, its session's clean-up left to run; then says if the network's as it should be
perl -e 'alarm shift; exec @ARGV or die "exec: $!"' "$@"; r=$?
[ $r = 142 ] && echo "FAIL out of time"
for i in 1 2 3 4 5 6 7 8; do curl -s -m 5 -o /dev/null https://api.ipify.org && [ -z "$(ifconfig utun123 2>/dev/null)" ] && exit $r; sleep 1; done
echo "FAIL the network isn't back:"; netstat -rn -f inet | head -24; networksetup -getdnsservers Ethernet; ps -axo user,args | grep -E '[t]un2socks|[f]oxhole-dns' | cut -c1-120
sudo node "$RUNNER_TEMP/new/dist/cli.js" restore; exit 1
