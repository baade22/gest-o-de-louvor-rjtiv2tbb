#!/usr/bin/env bash
# Liga o ambiente de TESTE (homologação) do LouvorFlow na mesma VPS da produção.
# Rodar como root, nesta pasta do clone do repositório, DEPOIS do instalar.sh (uma vez; pode repetir):
#
#   bash instalar-teste.sh teste.ibmaldeia.com.br
#
# Cria /opt/louvorflow-teste (banco e código do teste, separados da produção), os segredos do
# teste (sem WhatsApp, com outra chave de credenciais), o endereço no Caddy e libera o GitHub
# para publicar no teste e copiar os dados da produção para ele. A produção não é tocada:
# só o Caddy reinicia (alguns segundos).
set -euo pipefail

DOMINIO="${1:?informe o endereço do teste, ex.: teste.ibmaldeia.com.br}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
[ "$(id -u)" -eq 0 ] || { echo "Rode como root (sudo bash instalar-teste.sh ...)" >&2; exit 1; }
[ -f /etc/louvorflow/servidor.conf ] || { echo "Rode antes o instalar.sh (produção)." >&2; exit 1; }
# shellcheck disable=SC1091
. /etc/louvorflow/servidor.conf
APP=/opt/louvorflow-teste

echo "==> Pastas em $APP"
install -d -m 755 "$APP"
install -d -m 750 "$APP/pb_data"
install -d -m 755 -o deploy -g deploy "$APP/site" "$APP/pb_hooks" "$APP/pb_migrations"
install -d -m 700 /var/backups/louvorflow-teste

echo "==> Segredos do teste (só na 1ª vez)"
ENVT=/etc/louvorflow/louvorflow-teste.env
if [ ! -f "$ENVT" ]; then
  # 16 bytes em hexadecimal = 32 caracteres (o que $security.encrypt pede).
  chave="$(openssl rand -hex 16)"
  [ "${#chave}" -eq 32 ] || { echo "Não consegui gerar a chave." >&2; exit 1; }
  {
    echo "# Segredos do ambiente de TESTE. Nunca coloque aqui WHATSAPP_API_URL/WHATSAPP_API_KEY"
    echo "# nem o BANK_SYNC_TOKEN da produção: o teste mandaria mensagens e mexeria no financeiro"
    echo "# de verdade. Depois de mudar: louvorflow-reiniciar teste"
    echo
    echo "# Chave DIFERENTE da produção, de propósito: as credenciais de banco e integrações"
    echo "# copiadas da produção não abrem no teste, então ele não fala com banco nenhum."
    echo "LOUVORFLOW_CREDENTIALS_KEY=$chave"
    echo "WHATSAPP_MEDIA_BASE_URL=https://$DOMINIO"
    # Busca e baixador do YouTube e leitura por IA podem ser testados com as mesmas chaves.
    grep -E '^(YOUTUBE_API_KEY|YOUTUBE_API_URL|ANTHROPIC_API_KEY|LOUVORFLOW_AI_MODEL|LOUVORFLOW_AI_URL)=' \
      /etc/louvorflow/louvorflow.env 2>/dev/null || true
  } > "$ENVT"
  chmod 600 "$ENVT"
fi
if grep -Eq '^[[:space:]]*(WHATSAPP_API_(URL|KEY)|BANK_SYNC_TOKEN)=.+' "$ENVT"; then
  echo "ATENÇÃO: $ENVT tem chave do WhatsApp ou do conector bancário. Tire antes de continuar." >&2
  exit 1
fi

echo "==> Scripts"
install -d -m 755 /usr/local/lib/louvorflow
install -m 644 "$AQUI/comum.sh" /usr/local/lib/louvorflow/comum.sh
install -m 755 "$AQUI/reiniciar.sh" /usr/local/sbin/louvorflow-reiniciar
install -m 755 "$AQUI/teste-copiar-producao.sh" /usr/local/sbin/louvorflow-teste-copiar-producao

# O GitHub pode: reiniciar a produção ou o teste e copiar a produção para o teste.
cat > /etc/sudoers.d/louvorflow-deploy <<'SUDO'
deploy ALL=(root) NOPASSWD: /usr/local/sbin/louvorflow-reiniciar ""
deploy ALL=(root) NOPASSWD: /usr/local/sbin/louvorflow-reiniciar teste
deploy ALL=(root) NOPASSWD: /usr/local/sbin/louvorflow-teste-copiar-producao ""
SUDO
chmod 440 /etc/sudoers.d/louvorflow-deploy
visudo -cf /etc/sudoers.d/louvorflow-deploy

echo "==> Endereço do teste no Caddy"
touch "$COMPOSE_DIR/louvorflow.env"
sed -i '/^LOUVORFLOW_TESTE_DOMAIN=/d' "$COMPOSE_DIR/louvorflow.env"
echo "LOUVORFLOW_TESTE_DOMAIN=$DOMINIO" >> "$COMPOSE_DIR/louvorflow.env"
install -m 644 "$AQUI/teste.caddy" "$COMPOSE_DIR/sites/teste.caddy"

cd "$COMPOSE_DIR"
docker compose --profile teste build -q pocketbase-teste
docker compose --profile teste up -d --no-deps pocketbase-teste
# O Caddy ganha a pasta do site do teste: precisa ser recriado (o WhatsApp não desconecta).
docker compose up -d --no-deps --force-recreate caddy

cat <<FIM

Pronto. Próximos passos (detalhes em "Ambiente de teste" no deploy/louvorflow/README.md):
  1. No GitHub, crie a variável SITE_URL_TESTE=https://$DOMINIO e rode "Publicar no teste"
  2. Rode "Copiar produção para o teste" (ou aqui: louvorflow-teste-copiar-producao)
FIM
