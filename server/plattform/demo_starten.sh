#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Philipp Schnabel
# Oberfläche mit Beispieldaten starten (synthetischer Oktober 2026). Der echte Datenbestand bleibt unberührt:
# synthetisch.py lädt nur in eine Datenbank, deren Name "test" enthält, und löscht dort das Schema "bienen".
#   bash server/plattform/demo_starten.sh ["dbname=bienen_test user=bienen"] [Port, Vorgabe 8082]
# Lauscht nur auf 127.0.0.1. Von einem anderen Rechner: ssh -L 8082:127.0.0.1:8082 <server>, dann im Browser öffnen.
set -euo pipefail
DSN="${1:-${BIENEN_TEST_DSN:-dbname=bienen_test user=bienen}}"
PORT="${2:-8082}"
cd "$(dirname "$0")"
PY="${BIENEN_PYTHON:-python3}"
if [ -z "${BIENEN_PYTHON:-}" ] && [ -x /opt/bienen/venv/bin/python ]; then PY=/opt/bienen/venv/bin/python; fi
W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
export PYTHONDONTWRITEBYTECODE=1
"$PY" synthetisch.py --dsn "$DSN" --verzeichnis "$W/daten" --rundgaenge > "$W/laden.log" || { cat "$W/laden.log"; exit 1; }
"$PY" - "$W" "$DSN" <<'PY'
import json, secrets, sys
sys.path.insert(0, ".")
from api.anmeldung import passwort_hash
w, dsn = sys.argv[1:]
pw = secrets.token_hex(4)
with open(f"{w}/demo.toml", "w", encoding="utf-8") as f:
    f.write(f'dsn = {json.dumps(dsn)}\npasswort_hash = "{passwort_hash(pw)}"\nsitzungsschluessel = "{secrets.token_urlsafe(32)}"\n'
            f'cookie_sicher = false\n[protokolle]\nbienen_log = "{w}/daten/bienen_log"\numwelt_log = "{w}/daten/umwelt_log"\n')
print(f"\nPasswort für die Beispieldaten: {pw}")
PY
echo "Bienenstand: http://127.0.0.1:$PORT/#/?zeit=2026-10-31T22:00:00Z"
echo "Kontrolle:   http://127.0.0.1:$PORT/#/kontrolle?zeit=2026-11-01T11:00:00Z"
echo "Analysen:    http://127.0.0.1:$PORT/#/analysen?bis=2026-10-31T23:00:00Z"
echo "Beenden mit Strg+C"
BIENEN_PLATTFORM_CONFIG="$W/demo.toml" "$PY" -m uvicorn --factory api.app:erstellen --host 127.0.0.1 --port "$PORT" --log-level warning
