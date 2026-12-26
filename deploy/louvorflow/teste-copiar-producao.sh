#!/usr/bin/env bash
# Põe no ambiente de TESTE uma cópia fresca dos dados da produção, para testar com dados
# reais sem mexer neles. Instalado como /usr/local/sbin/louvorflow-teste-copiar-producao.
# O GitHub Actions chama isto pelo workflow "Copiar produção para o teste".
#
# O que acontece:
#  1. cópia consistente dos bancos da produção (com a produção ligada, sem parar ninguém);
#  2. nesta cópia: e-mail apontado para lugar nenhum, backup automático desligado,
#     endereço do app e nome trocados para o teste;
#  3. a cópia anterior do teste é apagada (o que foi feito no teste some);
#  4. o teste sobe e roda as migrações novas da main por cima dos dados reais, que é
#     exatamente o ensaio do que vai acontecer na produção.
#
# O WhatsApp não manda nada porque /etc/louvorflow/louvorflow-teste.env não tem as chaves,
# e as credenciais gravadas (bancos, integrações) não abrem porque o teste usa outra
# LOUVORFLOW_CREDENTIALS_KEY.
set -euo pipefail
# shellcheck disable=SC2034  # lido pelo comum.sh
AMBIENTE=teste
# shellcheck disable=SC1091
. /usr/local/lib/louvorflow/comum.sh

[ "$(id -u)" -eq 0 ] || { echo "Rode como root." >&2; exit 1; }
[ -f "$PROD_PB_DATA/data.db" ] || { echo "Não achei o banco da produção em $PROD_PB_DATA." >&2; exit 1; }
[ -f /etc/louvorflow/louvorflow-teste.env ] || { echo "O teste não está instalado (falta /etc/louvorflow/louvorflow-teste.env)." >&2; exit 1; }
DOMINIO="$(grep '^LOUVORFLOW_TESTE_DOMAIN=' "$COMPOSE_DIR/louvorflow.env" | cut -d= -f2-)"
[ -n "$DOMINIO" ] || { echo "Falta LOUVORFLOW_TESTE_DOMAIN em $COMPOSE_DIR/louvorflow.env." >&2; exit 1; }

# Trava de segurança: o teste nunca pode ter as chaves do WhatsApp.
if grep -Eq '^[[:space:]]*WHATSAPP_API_(URL|KEY)=.+' /etc/louvorflow/louvorflow-teste.env; then
  echo "O /etc/louvorflow/louvorflow-teste.env tem chave do WhatsApp: o teste mandaria mensagens de verdade. Parei." >&2
  exit 1
fi

NOVO="$APP/pb_data.novo"
rm -rf "$NOVO"
install -d -m 750 "$NOVO"
trap 'rm -rf "$NOVO"' EXIT

echo "==> Copiando os bancos da produção"
for db in data.db auxiliary.db; do
  if [ -f "$PROD_PB_DATA/$db" ]; then
    sqlite3 "$PROD_PB_DATA/$db" ".backup '$NOVO/$db'"
  fi
done

echo "==> Copiando os arquivos enviados (fotos, mídias, comprovantes)"
if [ -d "$PROD_PB_DATA/storage" ]; then
  # Links físicos: não ocupa espaço em dobro. O PocketBase nunca altera um arquivo já
  # gravado (troca = arquivo novo), e apagar no teste só tira o link do teste.
  cp -al "$PROD_PB_DATA/storage" "$NOVO/storage" 2>/dev/null || cp -a "$PROD_PB_DATA/storage" "$NOVO/storage"
fi

DB="$NOVO/data.db"
echo "==> Deixando a cópia segura para teste"
sqlite3 "$DB" "update _params set value = json_set(cast(value as text),
    '\$.smtp.enabled', json('true'),
    '\$.smtp.host', '127.0.0.1',
    '\$.smtp.port', 1,
    '\$.smtp.username', '',
    '\$.smtp.password', '',
    '\$.backups.cron', '',
    '\$.backups.s3.enabled', json('false'),
    '\$.meta.appURL', 'https://$DOMINIO',
    '\$.meta.appName', 'LouvorFlow (TESTE)')
  where id = 'settings' and json_valid(cast(value as text))"
conf="$(sqlite3 "$DB" "select json_extract(cast(value as text), '\$.smtp.host') || '|' || json_extract(cast(value as text), '\$.meta.appURL') from _params where id='settings'")"
[ "$conf" = "127.0.0.1|https://$DOMINIO" ] \
  || { echo "Não consegui desligar o e-mail desta cópia; parei para não mandar nada a ninguém." >&2; exit 1; }
[ "$(sqlite3 "$DB" 'PRAGMA integrity_check')" = "ok" ] || { echo "A cópia não passou na conferência (integrity_check)." >&2; exit 1; }

echo "==> Trocando os dados do teste"
compose stop "$SERVICO" 2>/dev/null || true
rm -rf "$PB_DATA"
mv "$NOVO" "$PB_DATA"
trap - EXIT

compose up -d --no-deps "$SERVICO"
if ! esperar_no_ar; then
  echo "O teste não subiu com estes dados (pode ser uma migração nova com erro). Log:" >&2
  compose logs --tail 60 "$SERVICO" >&2
  exit 1
fi

echo "==> Conferência (quantidade de registros no teste)"
for t in users people events fin_transactions media_assets; do
  printf '   %-20s %s\n' "$t" "$(sqlite3 "$PB_DATA/data.db" "select count(*) from $t" 2>/dev/null || echo '-')"
done
echo "Pronto: https://$DOMINIO tem os dados da produção de $(date '+%d/%m/%Y %H:%M')."
