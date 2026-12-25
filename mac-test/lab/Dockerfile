# A Linux with what a desktop has for whole-system mode: sudo, systemd-resolved (on its own D-Bus), iptables, iproute2.
FROM foxhole-sandbox:latest
RUN apt-get -o Acquire::http::Timeout=20 update && apt-get install -y --no-install-recommends systemd-resolved dbus sudo libpam-systemd && rm -rf /var/lib/apt/lists/*
ENTRYPOINT []
