#!/data/data/com.termux/files/usr/bin/sh
# PingPing stack launcher on the phone (Termux).
#   Caddy (HTTPS, public 9975, real Let's Encrypt IP cert; ACME on 443)
#     -> Node companion (loopback 127.0.0.1:9917 only)
#     -> Python Discord Gateway bridge (loopback 127.0.0.1:9981 only)
PP="$HOME/pingping-client"
cd "$PP" || exit 1
mkdir -p logs clips caddy/home caddy/data
export RPC_BRIDGE_HOST=127.0.0.1
export RPC_BRIDGE_PORT=9981
export RPC_BRIDGE_API_PORT=9981
export PORT=9917
export BIND_HOST=127.0.0.1

termux-wake-lock >/dev/null 2>&1 || true

# Allow the Termux user to bind low ports (443 for ACME renewals, 80 for
# Caddy's redirect listener). One-shot root sysctl; harmless if it cannot run.
if [ -x /debug_ramdisk/su ]; then
  /debug_ramdisk/su -c "sysctl -w net.ipv4.ip_unprivileged_port_start=0; pkill -x caddy 2>/dev/null; true" >/dev/null 2>&1 || true
fi

# (Re)add UPnP mappings — survives phone reboots; re-run after router reboots.
if command -v upnpc >/dev/null 2>&1; then
  upnpc -a <PHONE_LAN_IP> 9975 9975 TCP 0 >>logs/upnp.log 2>&1 || true
  upnpc -a <PHONE_LAN_IP> 443 443 TCP 0 >>logs/upnp.log 2>&1 || true
fi

# Stop previous PingPing instances (unique cmdlines; Minecraft java unaffected)
pkill -f "caddy-supervisor.sh" 2>/dev/null || true
pkill -x caddy 2>/dev/null || true
pkill -f "management/manage.py" 2>/dev/null || true
pkill -f "python3 rpc_bridge.py" 2>/dev/null || true
pkill -f "node server.js" 2>/dev/null || true
pkill -f "duckdns-loop.sh" 2>/dev/null || true
sleep 1

setsid nohup sh "$PP/duckdns-loop.sh" >>logs/duckdns.log 2>&1 </dev/null &
setsid nohup python3 rpc_bridge.py >>logs/rpc_bridge.log 2>&1 </dev/null &
setsid nohup node server.js >>logs/server.log 2>&1 </dev/null &
setsid nohup sh "$PP/caddy-supervisor.sh" >>logs/caddy-supervisor.log 2>&1 </dev/null &
setsid nohup python3 "$HOME/management/manage.py" >>logs/manage.log 2>&1 </dev/null &

sleep 3
{
  echo "--- startup check $(date) ---"
  echo "bridge:"
  curl -s --max-time 3 http://127.0.0.1:9981/health || echo "bridge unreachable"
  echo
  echo "node (loopback):"
  curl -s --max-time 3 http://127.0.0.1:9917/__pingping/health || echo "node unreachable"
  echo
  echo "https via caddy (loopback resolve):"
  curl -s --max-time 4 --resolve <YOUR_PUBLIC_IP>:9975:127.0.0.1 https://<YOUR_PUBLIC_IP>:9975/__pingping/health || echo "https unreachable"
  echo
} >>logs/startup-check.log 2>&1
