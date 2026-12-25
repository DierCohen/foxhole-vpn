#!/bin/sh
# Another network: eth0 goes, eth1 comes, its default route with METRIC ("none": without one)
ip link set eth0 down; ip addr add 10.0.0.2/24 dev eth1 2>/dev/null; ip link set eth1 up
[ "$1" = none ] && ip route add default via 10.0.0.1 dev eth1 || ip route add default via 10.0.0.1 dev eth1 proto dhcp metric $1
resolvectl dns eth1 10.0.0.1; resolvectl default-route eth1 yes
