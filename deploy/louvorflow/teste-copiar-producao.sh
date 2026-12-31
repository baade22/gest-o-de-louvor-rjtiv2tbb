#!/usr/bin/env bash
# Põe no ambiente de TESTE uma cópia fresca dos dados da produção, para testar com dados
# reais sem mexer neles. Instalado como /usr/local/sbin/louvorflow-teste-copiar-producao.
# O GitHub Actions chama isto pelo workflow "Copiar produção para o teste".
#
# O que acontece:
#  1. cópia consistente dos bancos da produção (com a produção ligada, sem parar ninguém);
#  2. nesta cópia: e-mail apontado para lugar nenhum, backup automático desligado,
#     endereço do app e nome trocados para o teste; dados pessoais embaralhados (nomes,
#     CPF, RG, telefones, e-mails, endereços, comprovantes, fotos, WhatsApp, pedidos de oração)
#     e registros de acesso fora. Valores, datas, categorias e escalas continuam iguais.
#     Só o MASTER continua com o próprio nome e e-mail, para conseguir entrar (31/12/2026);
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

echo "==> Copiando o banco da produção (sem os registros de acesso, que têm IPs e e-mails)"
sqlite3 "$PROD_PB_DATA/data.db" ".backup '$NOVO/data.db'"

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

echo "==> Embaralhando os dados pessoais"
# Só mexe se a tabela e a coluna existirem (migrações novas não quebram a cópia)
tem() { sqlite3 "$DB" "select count(*) from pragma_table_info('$1') where name='$2'" 2>/dev/null | grep -qx 1; }
troca() { # tabela coluna expressão
  tem "$1" "$2" && sqlite3 "$DB" "update \"$1\" set \"$2\" = $3 where coalesce(\"$2\", '') != ''" || true
}
apaga() { sqlite3 "$DB" "delete from \"$1\"" 2>/dev/null || true; }
# Contas do MASTER ficam como estão (entram no teste com a própria senha)
MASTERS="(select user_id from church_members where role = 'MASTER' or permissions like '%\"*\"%')"
ID4="upper(substr(id, 1, 4))"
FONE="'8190000' || printf('%04d', abs(random()) % 10000)"
MAIL="'p' || lower(id) || '@teste.invalid'"

for t in people people_signups; do
  troca "$t" name "'Pessoa ' || $ID4"
  troca "$t" phone "$FONE"; troca "$t" email "$MAIL"
  troca "$t" address "'Rua de Teste, ' || (abs(random()) % 900 + 1)"
  troca "$t" neighborhood "'Centro'"; troca "$t" zip_code "'50000-000'"
  troca "$t" document "''"; troca "$t" rg "''"; troca "$t" rg_issuer "''"
  troca "$t" notes "''"; troca "$t" prayer_request "''"; troca "$t" photo "''"
done
tem church_members display_name && sqlite3 "$DB" "update church_members set display_name = 'Equipe ' || $ID4, phone = ''
  where user_id not in $MASTERS"
tem users email && sqlite3 "$DB" "update users set email = 'u' || lower(id) || '@teste.invalid',
  name = 'Usuário ' || $ID4, avatar = '' where id not in $MASTERS"
for c in name partner_name; do troca church_event_registrations "$c" "'Inscrito ' || $ID4"; done
for c in phone partner_phone; do troca church_event_registrations "$c" "$FONE"; done
troca church_event_registrations email "$MAIL"; troca church_event_registrations notes "''"
troca assembly_online_voters name "'Votante ' || $ID4"
for c in cpf cpf_hash birth_date ip; do troca assembly_online_voters "$c" "''"; done
troca fin_transactions payer_name "'Contribuinte ' || $ID4"; troca fin_transactions payer_doc "''"
troca fin_bank_lines counterparty_name "'Contraparte ' || $ID4"
# Extrato: fica só a 1ª palavra (PIX, TED, TARIFA...), que é o que as regras usam
troca fin_bank_lines description "substr(description, 1, instr(description || ' ', ' ') - 1) || ' (teste)'"
troca fin_bank_removed description "'(teste)'"
troca fin_receipts sender_name "'Remetente ' || $ID4"; troca fin_receipts sender_phone "$FONE"
troca fin_receipts file "''"
troca fin_receipt_senders name "'Remetente ' || $ID4"; troca fin_receipt_senders phone "$FONE"
for c in document phone pix_key; do troca fin_suppliers "$c" "''"; done
troca fin_cards holder_name "'Portador ' || $ID4"; troca fin_signers document "''"
troca fin_card_statements file "''"
troca invitations name "'Convidado ' || $ID4"; troca invitations email "$MAIL"; troca invitations phone "$FONE"
troca site_prayer_requests name "'Pessoa ' || $ID4"; troca site_prayer_requests message "'Pedido de oração (teste)'"
troca whatsapp_contacts name "'Contato ' || $ID4"; troca whatsapp_contacts phone "$FONE"
troca whatsapp_contacts phone_key "lower(id)"
troca whatsapp_messages name "''"; troca whatsapp_messages phone "$FONE"
troca whatsapp_messages text "'(mensagem de teste)'"
for t in fin_bank_raw member_login_codes login_attempts admin_panel_unlocks _otps _authOrigins; do apaga "$t"; done
sqlite3 "$DB" "delete from _mfas where recordRef not in $MASTERS" 2>/dev/null || true

# Arquivos com dados pessoais (fotos, comprovantes, faturas, extratos) não vão para o teste
for col in people users fin_receipts fin_card_statements fin_bank_imports whatsapp_messages; do
  cid="$(sqlite3 "$DB" "select id from _collections where name = '$col'")"
  [ -n "$cid" ] && rm -rf "${NOVO:?}/storage/$cid"
done
n="$(sqlite3 "$DB" "select count(*) from people where coalesce(document, '') != ''" 2>/dev/null || echo 0)"
[ "$n" = "0" ] || { echo "Ainda há CPF nas fichas da cópia; parei." >&2; exit 1; }
sqlite3 "$DB" "VACUUM"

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
echo "Pronto: https://$DOMINIO tem os dados da produção de $(date '+%d/%m/%Y %H:%M'), com os dados pessoais embaralhados."
