#!/bin/sh
# As boot.sh, with NetworkManager running over systemd-resolved, as on a desktop
mkdir -p /etc/NetworkManager/conf.d /run/NetworkManager
printf '[main]\ndns=systemd-resolved\nauth-polkit=false\nplugins=keyfile\n[keyfile]\nunmanaged-devices=none\n[logging]\nlevel=INFO\n' > /etc/NetworkManager/NetworkManager.conf
rm -f /etc/NetworkManager/conf.d/* /usr/lib/NetworkManager/conf.d/*unmanaged* 2>/dev/null
export NM=1
exec /bench/boot.sh /bench/nmrun.sh "$@"
