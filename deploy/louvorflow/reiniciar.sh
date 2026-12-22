#!/usr/bin/env bash
# Reinicia o PocketBase do LouvorFlow para carregar hooks e migrações novos.
# Antes, guarda uma cópia dos bancos (as 10 últimas ficam em /var/backups/louvorflow/antes-do-deploy).
# O GitHub Actions chama isto a cada publicação (sudo liberado só para este script):
#   louvorflow-reiniciar          produção  (workflow "Publicar em produção")
#   louvorflow-reiniciar teste    teste     (todo merge na main)
set -euo pipefail
case "${1:-}" in
  '') AMBIENTE=producao ;;
  teste) AMBIENTE=teste ;;
  *) echo "Uso: louvorflow-reiniciar [teste]" >&2; exit 2 ;;
esac
# shellcheck disable=SC1091
. /usr/local/lib/louvorflow/comum.sh

if compose ps --status running --services 2>/dev/null | grep -qx "$SERVICO"; then
  copiar_bancos "$LOCAL_BACKUPS/antes-do-deploy/$(date +%Y%m%d-%H%M%S)"
  manter_ultimas "$LOCAL_BACKUPS/antes-do-deploy" 10
fi

# Reconstrói só se o Dockerfile mudou (versão nova do PocketBase); senão, só reinicia.
compose build -q "$SERVICO"
compose up -d --no-deps "$SERVICO"
compose restart "$SERVICO"

if esperar_no_ar; then
  echo "LouvorFlow ($AMBIENTE) no ar."
else
  echo "O PocketBase não subiu. Últimas linhas do log:" >&2
  compose logs --tail 40 "$SERVICO" >&2
  exit 1
fi
