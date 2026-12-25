#!/bin/bash
# ca.sh DIR: a certificate authority for the test alone, and the stand-in's certificate from it
mkdir -p "$1" && cd "$1" || exit 1
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 2 -subj "/CN=Foxhole test" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout srv.key -out srv.csr -subj "/CN=one.one.one.one" 2>/dev/null
printf 'subjectAltName=DNS:one.one.one.one,DNS:cloudflare-dns.com,DNS:api.ipify.org,DNS:www.cloudflare.com,DNS:*.example\n' > ext
openssl x509 -req -in srv.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out srv.pem -days 2 -extfile ext 2>/dev/null && ls ca.pem srv.pem
