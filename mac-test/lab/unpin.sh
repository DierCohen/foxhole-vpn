#!/bin/sh
ip route show | awk '/^(1\.1\.1\.1|151\.101\.)/{print $1}' | while read d; do ip route del $d; done
