#!/bin/sh
# As linux-boot.sh (../), but the computer takes itself for a Mac: en0, macOS's commands (tool.sh), its root script and DNS relay
grep -q "$(hostname)" /etc/hosts || echo "127.0.1.1 $(hostname)" >> /etc/hosts
ip link set lo up; ip link add en0 type dummy; ip addr add 192.168.9.2/24 dev en0; ip link set en0 up
ip addr add 192.168.9.53/32 dev lo; ip route add default via 192.168.9.1 dev en0
for t in route netstat networksetup ifconfig scutil killall ipconfig; do rm -f /usr/bin/$t /sbin/$t; cp /bench/mac/tool.sh /usr/bin/$t; chmod 755 /usr/bin/$t; done
echo "export KEEP=$KEEP DHCP=$DHCP" > /tmp/env; sed -i '2i [ -r /tmp/env ] \&\& . /tmp/env' /usr/bin/networksetup
export STANDIN=/tmp/standin ROAM=/new/dist/roam.js RUNNER_TEMP=/tmp; bash /mt/ca.sh $STANDIN >/dev/null || echo "no certificate"
echo "151.101.1.91 vpn.mozilla.org" >> /etc/hosts; node /mt/inet.mjs $STANDIN 192.168.9.53 > /tmp/inet.out 2>&1 &
for i in $(seq 50); do grep -q '^up' /tmp/inet.out && break; sleep 0.1; done
sed 's/eth0/en0/' /mt/standin.sh > /tmp/standin.sh; bash /tmp/standin.sh on; echo 'nameserver 192.168.9.53' > /etc/resolv.conf; chmod 666 /etc/resolv.conf
echo 'node ALL=(root) NOPASSWD: ALL' > /etc/sudoers.d/bench; chmod 440 /etc/sudoers.d/bench; chmod -R a+rX $STANDIN
export NODE_EXTRA_CA_CERTS=$STANDIN/ca.pem
exec setpriv --reuid=1000 --regid=1000 --init-groups env HOME=/home/node USER=node PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin "$@"
