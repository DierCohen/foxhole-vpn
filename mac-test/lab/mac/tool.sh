#!/bin/sh
# macOS's tools, played on Linux by its own, for roam.mjs: the uplink is en0, its service "Ethernet". KEEP=1: a route put in
# by hand outlives the network, as it may on a Mac (put back at once here)
n=$(basename "$0"); DNSF=/tmp/mac.dns; MAN=/tmp/mac.manual; OFF=/tmp/mac.off
nap() { sleep "$(awk "BEGIN{print $1/1000}")"; }
dnsnow() { d=$(cat $DNSF 2>/dev/null); if [ -e $OFF ]; then : > /etc/resolv.conf; elif [ -z "$d" ] || [ "$d" = Empty ]; then echo 'nameserver 192.168.9.53' > /etc/resolv.conf; else for a in $d; do echo "nameserver $a"; done > /etc/resolv.conf; fi; }
case "$n" in
  route) nap 4; shift
    case "$1 $2" in
      "get "*) t=$2; [ "$t" = default ] && t=1.2.3.4; r=$(ip route get "$t" 2>/dev/null | head -1); d=$(echo "$r" | sed -n 's/.* dev \([^ ]*\).*/\1/p'); g=$(echo "$r" | sed -n 's/.* via \([^ ]*\).*/\1/p')
        [ -z "$d" ] && { echo "route: writing to routing socket: not in table" >&2; exit 1; }
        printf '   route to: %s\n%s  interface: %s\n' "$2" "${g:+    gateway: $g
}" "$d"; exit 0 ;;
    esac
    verb=$1; shift; six=""; [ "$1" = -inet6 ] && { six=-6; shift; }; shift; dest=$1; shift
    if [ -n "$six" ]; then [ "$verb" = add ] && { ip -6 route add blackhole "$dest"; exit 0; } || { ip -6 route del blackhole "$dest"; exit 0; }; fi
    [ "$verb" = delete ] && { ip route del "$dest"; exit $?; }
    # as macOS does: the best match for the address is changed, whatever covers it, if it has no route of its own
    [ "$verb" = change ] && { ip route show "$dest" | grep -q . || { [ "${dest%%.*}" -lt 128 ] && dest=0.0.0.0/1 || dest=128.0.0.0/1; }; verb=replace; }
    case "$1" in -interface) set -- dev "$2" ;; 198.18.0.1) set -- dev utun123 ;; *) set -- via "$1" ;; esac
    exec ip route "$verb" "$dest" "$@" ;;
  netstat) nap 8
    case "$*" in *"-p tcp"*) ss -tan | awk 'NR>1{print "tcp4 0 0 "$4" "$5" "($1=="ESTAB"?"ESTABLISHED":$1)}' ;; *inet6*) ip -6 route | sed -n 's/^blackhole \([^ ]*\) .*/\1    ::1    UGRS    lo0/p' ;;
      *) echo "Routing tables"; ip route | sed -e 's/^0.0.0.0\/1/0\/1/; s/^128.0.0.0\/1/128.0\/1/' | awk '{gw="link#9"; d=""; for(i=1;i<NF;i++){if($i=="via")gw=$(i+1); if($i=="dev")d=$(i+1)} print $1"   "gw"   UGScg   "d}' ;; esac ;;
  networksetup) nap 70
    case "$1" in
      -listnetworkserviceorder) printf 'An asterisk (*) denotes that a network service is disabled.\n(%s) Ethernet\n(Hardware Port: Ethernet, Device: en0)\n\n' "$([ -e $OFF ] && echo '*' || echo 1)" ;;
      -listallnetworkservices) printf 'An asterisk (*) denotes that a network service is disabled.\n%sEthernet\n' "$([ -e $OFF ] && echo '*')" ;;
      -getdnsservers) d=$(cat $DNSF 2>/dev/null); if [ -z "$d" ] || [ "$d" = Empty ]; then echo "There aren't any DNS Servers set on Ethernet."; else for a in $d; do echo $a; done; fi ;;
      -setdnsservers) shift 2; echo "$*" > $DNSF; dnsnow ;;
      -setmanual) echo "$3 $5" > $MAN ;;
      -setdhcp) rm -f $MAN ;;
      -setnetworkserviceenabled)
        if [ "$3" = off ]; then touch $OFF; ip route | sed -n 's/ dev en0.*//p' | grep ' via ' | grep -v ^default > /tmp/mac.kept; ip addr flush dev en0; ip link set en0 down; dnsnow
        else sleep ${DHCP:-1}; a="192.168.9.2 192.168.9.1"; [ -e $MAN ] && a=$(cat $MAN); set -- $a; ip addr add $1/24 dev en0; ip link set en0 up; [ -z "$KEEP" ] || while read -r r; do ip route add ${r%% via *} via $2 dev en0 2>/dev/null; done < /tmp/mac.kept; ip route add default via $2 dev en0; rm -f $OFF; dnsnow; fi ;;
    esac ;;
  scutil) sed -n 's/^nameserver /  nameserver[0] : /p' /etc/resolv.conf ;;
  ifconfig) [ $# = 1 ] && { ip link show "$1" 2>/dev/null | grep -q . || { echo "ifconfig: interface $1 does not exist" >&2; exit 1; }; ip addr show "$1"; exit 0; }
    case "$1 $2" in "utun123 198.18.0.1") ip addr add 198.18.0.1/32 dev utun123; ip link set utun123 up
        # a connection opened through the tunnel stays in it, whatever's routed around it later (seen on macOS 15 and 26)
        ip rule add from 198.18.0.1 table 99 pref 99 2>/dev/null; ip route add default dev utun123 table 99 ;; "en0 down") ip link set en0 down; : > /etc/resolv.conf ;; "en0 up") ip link set en0 up; ip route add default via 192.168.9.1 dev en0 2>/dev/null; dnsnow ;; esac ;;
  killall|ipconfig) nap 5 ;;
esac
