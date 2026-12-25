#!/bin/bash
# standin.sh on|off: what leaves by the uplink for inet.mjs's addresses goes to it instead, whether pf's or iptables'
VPN=203.0.113.1; NETS="203.0.113.0/24 198.51.100.0/24"
if [ "$(uname)" = Darwin ]; then
  A=com.apple/a-standin # before the kill switch's (com.apple/foxhole), whose rules would stop it
  [ "$1" = off ] && { sudo pfctl -a $A -F all 2>/dev/null; exit 0; }
  sudo pfctl -s rules 2>/dev/null | grep -q 'anchor "com.apple/\*"' || sudo pfctl -f /etc/pf.conf 2>/dev/null
  { echo "rdr pass on lo0 inet proto tcp from any to $VPN port 443 -> 127.0.0.1 port 8443"
    for n in $NETS; do echo "rdr pass on lo0 inet proto tcp from any to $n port 80 -> 127.0.0.1 port 8080"; done
    for n in $NETS; do echo "pass out quick on en0 route-to (lo0 127.0.0.1) inet proto tcp from any to $n flags S/SA keep state"; done
    while read -r ip; do echo "pass out quick on en0 inet from any to $ip flags any no state"; done < "$RUNNER_TEMP/kept.txt"; } | sudo pfctl -a $A -f - 2>&1 | grep -v ALTQ # the runner's own, which the kill switch would stop
  sudo pfctl -s info 2>/dev/null | grep -q 'Status: Enabled' || sudo pfctl -E 2>&1 | grep -v ALTQ
  sudo pfctl -a $A -s nat 2>/dev/null; sudo pfctl -a $A -s rules 2>/dev/null
else
  iptables -t nat -A OUTPUT -o eth0 -p tcp -d $VPN --dport 443 -j REDIRECT --to-ports 8443
  for n in $NETS; do iptables -t nat -A OUTPUT -o eth0 -p tcp -d $n --dport 80 -j REDIRECT --to-ports 8080; done
fi
