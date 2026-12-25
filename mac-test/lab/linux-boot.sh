#!/bin/sh
# The Mac test's scripts (/mt) tried here first: one network, the stand-in on the same computer, iptables in pf's place
grep -q "$(hostname)" /etc/hosts || echo "127.0.1.1 $(hostname)" >> /etc/hosts
ip link set lo up; ip link add eth0 type dummy; ip addr add 192.168.9.2/24 dev eth0; ip link set eth0 up
ip addr add 192.168.9.53/32 dev lo; ip route add default via 192.168.9.1 dev eth0 proto dhcp metric 600
export STANDIN=/tmp/standin ROAM=/new/dist/roam.js; bash /mt/ca.sh $STANDIN >/dev/null || echo "no certificate"
node /bench/dns53.mjs & node /mt/inet.mjs $STANDIN 192.168.9.53 > /tmp/inet.out 2>&1 &
for i in $(seq 50); do grep -q '^up' /tmp/inet.out && break; sleep 0.1; done; cat /tmp/inet.out
bash /mt/standin.sh on; echo 'nameserver 192.168.9.53' > /etc/resolv.conf
export NODE_EXTRA_CA_CERTS=$STANDIN/ca.pem METRIC0=1 ROOT=1
exec /bench/boot.sh "$@"
