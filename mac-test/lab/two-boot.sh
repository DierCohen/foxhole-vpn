#!/bin/sh
# As boot.sh, with no network but the one made here: eth0 to a router (192.168.9.1), behind it two-inet.mjs's internet. eth1: a second network (10.0.0.1), down.
# DEFAULT: the default route's metric ("none": without one). OTHER: another VPN on (halves, wgquick, exitnode)
grep -q "$(hostname)" /etc/hosts || echo "127.0.1.1 $(hostname)" >> /etc/hosts # as every system knows its own name: sudo asks
bash /mt/ca.sh /tmp/ca >/dev/null || echo "no certificate"
ip link set lo up; ip netns add inet 2>/dev/null || { echo "no second network here"; exit 1; }
for n in 0 1; do ip link add eth$n type veth peer name up$n netns inet; ip -n inet link set up$n up; done
ip -n inet link set lo up; ip -n inet addr add 192.168.9.1/24 dev up0; ip -n inet addr add 10.0.0.1/24 dev up1; ip -n inet route add 192.168.9.0/24 dev up0 scope link table local; ip -n inet route add 10.0.0.0/24 dev up1 scope link table local; ip -n inet route add local 0.0.0.0/0 dev lo table local
ip addr add 192.168.9.2/24 dev eth0; ip link set eth0 up
if [ "${DEFAULT:-600}" = none ]; then ip route add default via 192.168.9.1 dev eth0; else ip route add default via 192.168.9.1 dev eth0 proto dhcp metric ${DEFAULT:-600}; fi
ip netns exec inet node /bench/two-inet.mjs 192.168.9.1,10.0.0.1 > /tmp/inet.err 2>&1 &
for i in $(seq 60); do grep -q '^up$' /tmp/inet.log 2>/dev/null && break; sleep 0.05; done
echo 'nameserver 192.168.9.1' > /etc/resolv.conf
case "$OTHER" in
  halves) ip link add tun7 type dummy; ip addr add 10.8.0.2/24 dev tun7; ip link set tun7 up; ip route add 0.0.0.0/1 via 10.8.0.1 dev tun7; ip route add 128.0.0.0/1 via 10.8.0.1 dev tun7 ;;
  wgquick) ip link add wg0 type dummy; ip addr add 10.9.0.2/32 dev wg0; ip link set wg0 up; ip route add default dev wg0 table 51820; ip rule add not fwmark 51820 table 51820; ip rule add table main suppress_prefixlength 0 ;;
  exitnode) ip link add tailscale0 type dummy; ip addr add 100.101.102.103/32 dev tailscale0; ip link set tailscale0 up; ip route add default dev tailscale0 table 52; ip route add throw 192.168.9.0/24 table 52; ip rule add priority 5270 lookup 52 ;;
esac
cp /bench/switch.sh /usr/local/bin/switch; chmod 755 /usr/local/bin/switch
[ "$NODE_EXTRA_CA_CERTS" ] || export NODE_EXTRA_CA_CERTS=/tmp/ca/ca.pem; export METRIC0=1
exec ${BOOT:-/bench/boot.sh} "$@"
