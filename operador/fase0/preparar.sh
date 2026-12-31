#!/usr/bin/env bash
# Prepara o ambiente da Fase 0 (macOS ou Linux). Uso: ./preparar.sh
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
"$PY" -m venv .venv
. .venv/bin/activate
pip install -q --upgrade pip
pip install -q -r requirements.txt
# O vosk depende do pacote "srt", que às vezes não instala; o teste não precisa dele.
pip install -q --no-deps vosk
python -m unittest -q test_fase0.py
echo
echo "Pronto. Agora:"
echo "  source .venv/bin/activate"
echo "  python fase0.py slides roteiro.txt"
echo "  python fase0.py testar ~/Downloads/live.mp4 roteiro.txt"
