#!/data/data/com.termux/files/usr/bin/sh
# DuckDNS refresh loop (every 5 minutes). Started by start-phone.sh.
while true; do
  sh "$HOME/pingping-client/duckdns-update.sh"
  sleep 300
done
