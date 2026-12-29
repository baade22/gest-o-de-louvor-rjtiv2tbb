#!/usr/bin/env bash
# Prepara o Operador (macOS ou Linux). Uso: ./preparar.sh
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
"$PY" -m venv .venv
. .venv/bin/activate
pip install -q --upgrade pip
pip install -q -r requirements.txt
pip install -q --no-deps vosk
python -m unittest -q test_app.py
echo
echo "Pronto. Agora:"
echo "  source .venv/bin/activate"
echo "  python operador.py --listar-entradas"
echo "  python operador.py --holyrics http://IP-DO-PC-DO-HOLYRICS:8091 --token SEU_TOKEN --entrada N"
