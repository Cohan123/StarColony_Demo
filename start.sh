#!/bin/sh
# StarColony starten.
#   ./start.sh            Vordergrund (Ctrl+C zum Stoppen), öffnet Browser
#   ./start.sh --daemon   Server im Hintergrund starten, Browser öffnen, sofort beenden
#   ./start.sh --no-browser  Nur Server (Vordergrund), kein Browser
set -e
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$DIR"
PORT=4173
URL="http://127.0.0.1:$PORT"

if [ ! -d node_modules ]; then
  echo "Installiere Abhängigkeiten …"
  npm install
fi
echo "Baue StarColony …"
npm run build >/dev/null

open_browser() {
  if [ -n "${DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
    (sleep 1; xdg-open "$URL" >/dev/null 2>&1) &
  fi
}

case "${1:-}" in
  --daemon)
    if curl -fsS --max-time 2 "$URL" >/dev/null 2>&1; then
      echo "StarColony läuft bereits: $URL"
    else
      nohup python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR/dist" \
        >"$DIR/.starcolony-server.log" 2>&1 &
      echo $! >"$DIR/.starcolony-server.pid"
      sleep 1
      echo "StarColony läuft: $URL (PID $(cat "$DIR/.starcolony-server.pid"))"
      echo "Stoppen: kill \$(cat $DIR/.starcolony-server.pid)"
    fi
    open_browser
    ;;
  --no-browser)
    echo "StarColony läuft: $URL"
    exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR/dist"
    ;;
  *)
    echo "StarColony läuft: $URL (Ctrl+C zum Stoppen)"
    open_browser
    exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR/dist"
    ;;
esac
