#!/data/data/com.termux/files/usr/bin/sh
# Keeps pingpingpp.duckdns.org pointed at the current public IP.
# Token/domain from pingping-client/.env (DUCKDNS_TOKEN, DUCKDNS_DOMAIN). Never printed.
PP="$HOME/pingping-client"
TOKEN=$(grep '^DUCKDNS_TOKEN=' "$PP/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')
DOMAIN=$(grep '^DUCKDNS_DOMAIN=' "$PP/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')
[ -n "$TOKEN" ] && [ -n "$DOMAIN" ] || exit 0
curl -s --max-time 10 "https://www.duckdns.org/update?domains=$DOMAIN&token=$TOKEN" >/dev/null 2>&1 || true
