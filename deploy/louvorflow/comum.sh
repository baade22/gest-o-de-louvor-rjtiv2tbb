# shellcheck shell=bash disable=SC2034
# Caminhos e funções usados pelos scripts do LouvorFlow no servidor.
# instalar.sh copia para /usr/local/lib/louvorflow/comum.sh.
#
# Dois ambientes na mesma VPS: produção (o padrão) e teste (homologação). Um script que
# mexe no teste define AMBIENTE=teste ANTES de carregar este arquivo.
AMBIENTE="${AMBIENTE:-producao}"
if [ "$AMBIENTE" = "teste" ]; then
  APP=/opt/louvorflow-teste
  SERVICO=pocketbase-teste
  LOCAL_BACKUPS=/var/backups/louvorflow-teste
else
  APP=/opt/louvorflow
  SERVICO=pocketbase
  LOCAL_BACKUPS=/var/backups/louvorflow
fi
PB_DATA=$APP/pb_data
# Produção, sempre (o teste copia daqui).
PROD_PB_DATA=/opt/louvorflow/pb_data

# Pasta do docker-compose (deploy/whatsapp do clone do repositório), gravada pelo instalar.sh.
# shellcheck disable=SC1091
. /etc/louvorflow/servidor.conf

# --profile teste: o serviço pocketbase-teste só existe para o compose com esse perfil.
# Não liga nada sozinho: comandos com nome de serviço só mexem naquele serviço.
compose() {
  docker compose --project-directory "$COMPOSE_DIR" --profile teste "$@"
}

# Cópia consistente dos bancos SQLite com o PocketBase ligado (sem pegar escrita pela metade).
copiar_bancos() {
  local destino="$1"
  install -d -m 700 "$destino"
  for db in data.db auxiliary.db; do
    if [ -f "$PB_DATA/$db" ]; then
      sqlite3 "$PB_DATA/$db" ".backup '$destino/$db'"
    fi
  done
}

# Apaga as cópias mais antigas de uma pasta, deixando as N mais novas.
manter_ultimas() {
  local pasta="$1" n="$2"
  [ -d "$pasta" ] || return 0
  find "$pasta" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r | tail -n +"$((n + 1))" \
    | while read -r velho; do rm -rf "${pasta:?}/$velho"; done
}

esperar_no_ar() {
  for _ in $(seq 1 30); do
    if compose exec -T "$SERVICO" wget -q -O /dev/null http://127.0.0.1:8090/api/health 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}
