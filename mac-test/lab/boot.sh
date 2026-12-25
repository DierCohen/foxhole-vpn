#!/bin/sh
# In the bench's container, as root: D-Bus and systemd-resolved up with the uplink's DNS, as a desktop has them, then the
# command given, as an ordinary user.
DNS=$(awk '/^nameserver/{print $2; exit}' /etc/resolv.conf)
mkdir -p /run/dbus /run/systemd/resolve && chown systemd-resolve:systemd-resolve /run/systemd/resolve
[ -n "$METRIC0" ] || { GW=$(ip route | awk "/^default/{print \$3; exit}"); ip route del default; ip route add default via $GW dev eth0 proto dhcp metric 600; }
dbus-daemon --system --fork
if [ -z "$NO_RESOLVED" ]; then
  /lib/systemd/systemd-resolved >/tmp/resolved.log 2>&1 &
  for i in $(seq 50); do resolvectl status >/dev/null 2>&1 && break; sleep 0.1; done
  resolvectl dns eth0 "$DNS" && resolvectl default-route eth0 yes
  [ -z "$HANG_DNS" ] || resolvectl dns eth0 192.0.2.1
  echo 'nameserver 127.0.0.53' > /etc/resolv.conf
fi
[ -z "$NM" ] || { NetworkManager --log-level=INFO >/tmp/nm.log 2>&1; for i in $(seq 30); do nmcli -t general status >/dev/null 2>&1 && break; sleep 0.1; done; sleep 1; resolvectl dns eth0 "$DNS"; resolvectl default-route eth0 yes; }
echo 'node ALL=(root) NOPASSWD: /usr/sbin/iptables -S, /usr/sbin/iptables -S -v, /usr/sbin/ip6tables -S, /usr/bin/pkill, /bench/root.sh, /bench/unpin.sh, /usr/local/bin/switch, /usr/sbin/ip, /usr/bin/ip' > /etc/sudoers.d/bench
chmod 440 /etc/sudoers.d/bench
[ -z "$SUDO_PW" ] || { echo "node:$SUDO_PW" | chpasswd; echo 'node ALL=(ALL) ALL' > /etc/sudoers.d/a-pw; chmod 440 /etc/sudoers.d/a-pw; }
[ -z "$ROOT" ] || exec "$@"
exec setpriv --reuid=1000 --regid=1000 --init-groups env HOME=/home/node USER=node "$@"
