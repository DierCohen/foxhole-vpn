#!/bin/sh
# two networks NetworkManager knows: "one" (eth0), on; "two" (eth1), off till it's asked for
nmcli connection add type ethernet con-name one ifname eth0 autoconnect no ipv4.method manual ipv4.addresses 192.168.9.2/24 ipv4.gateway 192.168.9.1 ipv4.dns 192.168.9.1 ipv6.method disabled >/dev/null || exit 1
nmcli connection add type ethernet con-name two ifname eth1 autoconnect no ipv4.method manual ipv4.addresses 10.0.0.2/24 ipv4.gateway 10.0.0.1 ipv4.dns 10.0.0.1 ipv6.method disabled >/dev/null || exit 1
nmcli connection up one >/dev/null 2>&1; sleep 1
echo "before: $(nmcli -t -f DEVICE,STATE,CONNECTION device | tr '\n' ' ') | $(ip route show default | tr '\n' ' ') | $(resolvectl dns eth0)"
exec "$@"
