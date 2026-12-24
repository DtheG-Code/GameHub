#!/usr/bin/env bash
# Richtet den Game Hub Server auf einem Linux-Server als Dienst ein (Ubuntu, Debian und andere mit systemd).
#
#   sudo ./install.sh https://mein-server.de:8443
#
# Die Adresse ist die, unter der Game Hub den Server von aussen erreicht (Domain oder feste IP, mit Port).
# Das Skript legt einen eigenen Benutzer ohne Anmeldung an, kopiert das Programm nach /opt/gamehub-server,
# legt die Daten in /var/lib/gamehub ab und startet den Dienst "gamehub". Ports an der Firewall oeffnet es nicht.
set -euo pipefail

URL="${1:-}"
if [[ $EUID -ne 0 ]]; then echo "Bitte mit sudo starten." >&2; exit 1; fi
if [[ ! "$URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ ]]; then
  echo "Aufruf: sudo ./install.sh https://ADRESSE:PORT   (zum Beispiel https://mein-server.de:8443)" >&2; exit 1
fi
PORT="$(sed -E 's#^https://[^:/]+:?##' <<<"$URL")"; PORT="${PORT:-443}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v openssl >/dev/null || { echo "openssl fehlt. Installieren mit: apt install openssl" >&2; exit 1; }
NODE="$(command -v node || true)"
if [[ -z "$NODE" ]] || (( $("$NODE" -p 'process.versions.node.split(".")[0]') < 18 )); then
  echo "Node.js ab Version 18 fehlt. Installieren mit: apt install nodejs   (oder von nodejs.org)" >&2; exit 1
fi

id -u gamehub >/dev/null 2>&1 || useradd --system --home-dir /var/lib/gamehub --shell /usr/sbin/nologin gamehub
install -d -m 0755 /opt/gamehub-server
install -m 0644 "$HERE/gamehub-server.js" /opt/gamehub-server/gamehub-server.js
install -d -m 0700 -o gamehub -g gamehub /var/lib/gamehub

# Ports unter 1024 darf nur ein Dienst mit dieser einen Zusatzberechtigung oeffnen
CAPS=""; (( PORT < 1024 )) && CAPS="AmbientCapabilities=CAP_NET_BIND_SERVICE"

cat > /etc/systemd/system/gamehub.service <<UNIT
[Unit]
Description=Game Hub Server (Freunde, Lobbys, Abgleich)
After=network-online.target
Wants=network-online.target

[Service]
User=gamehub
Group=gamehub
Environment=GAMEHUB_DATA=/var/lib/gamehub
Environment=GAMEHUB_PORT=$PORT
Environment=GAMEHUB_URL=$URL
ExecStart=$NODE /opt/gamehub-server/gamehub-server.js
Restart=always
RestartSec=3
$CAPS
# Der Dienst sieht nur, was er braucht
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
LockPersonality=true
ReadWritePaths=/var/lib/gamehub
MemoryMax=256M

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable gamehub >/dev/null
systemctl restart gamehub
sleep 2

if ! systemctl is-active --quiet gamehub; then
  echo "Der Dienst ist nicht gestartet. Ursache:" >&2; journalctl -u gamehub -n 20 --no-pager >&2; exit 1
fi

echo
echo "Game Hub Server laeuft als Dienst \"gamehub\" auf Port $PORT."
echo "Noch zu tun: Port $PORT von aussen erreichbar machen, TCP fuer alles und UDP fuer den Aufbau von Sprachverbindungen:"
echo "  sudo ufw allow $PORT/tcp && sudo ufw allow $PORT/udp"
echo
echo "Die Einladung fuer dich als Besitzer (einmal gueltig, 48 Stunden) steht im Protokoll des Dienstes:"
echo
journalctl -u gamehub -n 30 --no-pager -o cat | grep -A3 'Einladung fuer den Besitzer' || echo "  (schon vergeben. Eine neue:  sudo systemctl kill -s USR2 gamehub && sudo journalctl -u gamehub -n 8 -o cat)"
