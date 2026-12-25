#!/bin/sh
# run.sh linux|mac|two|nm BUILDS "docker args" COMMAND…: whole-system mode in a container with networks of its own and
# nothing of the real one. BUILDS: a folder with base/ and new/, each a build (dist, assets, package.json) with node_modules.
#   linux, mac   the Mac test's scripts (..), on Linux as it is, or on a container that takes itself for a Mac:
#                run.sh linux B "-e LAG=100 -e STRICT=1 -e WATCH=10" node /mt/roam.mjs /new/dist same 4
#                run.sh mac B "-e LAG=100 -e STRICT=1 -e WATCH=10" node --import /bench/as-mac.mjs /mt/roam.mjs /new/dist link 5
#   two, nm      a router with an internet behind it and a second network, the latter's by NetworkManager; for the kill switch too:
#                run.sh two B "-e LAG=100 -e DIRECT=1 -e KS=1 -e WATCH=16" node /bench/two-roam.mjs /new/dist 4   (SAME=1: back to the first)
#                run.sh nm B "-e NMCLI=1 -e LAG=100 -e DIRECT=1 -e WATCH=16" /bench/nmtwo.sh node /bench/two-roam.mjs /new/dist 4
# The images: docker build -t fxbench . ; docker build -t fxbench-nm -f Dockerfile.nm .
here=$(cd "$(dirname "$0")" && pwd); kind=$1; builds=$(cd "$2" && pwd); args=$3; shift 3; image=fxbench
case $kind in
  linux) boot=/bench/linux-boot.sh ;;
  mac) boot=/bench/mac/boot.sh; args="$args --sysctl net.ipv4.conf.all.rp_filter=0 --sysctl net.ipv4.conf.default.rp_filter=0" ;;
  two) boot=/bench/two-boot.sh ;;
  nm) boot=/bench/two-boot.sh; image=fxbench-nm; args="$args -e ROOT=1 -e NM=1" ;;
esac
[ "$HALF" ] && docker run --rm --network none $image cat /usr/bin/resolvectl > "$HALF" && chmod 755 "$HALF" && args="$args -v $here/half.sh:/usr/bin/resolvectl:ro -v $HALF:/usr/bin/resolvectl.real:ro"
exec timeout 110 docker run --rm --network none --cap-add NET_ADMIN --cap-add SYS_ADMIN --device /dev/net/tun -v "$builds/base:/base:ro" -v "$builds/new:/new:ro" -v "$here:/bench:ro" -v "$here/..:/mt:ro" $args $image $boot "$@"
