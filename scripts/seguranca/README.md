# Teste de isolamento entre igrejas

Cria duas igrejas num PocketBase local e confere, como usuário da igreja A (MASTER e músico),
que nada da igreja B aparece, muda, some ou é criado: todas as coleções com `church_id`
(listar, ver, alterar, mover para a própria igreja, criar na outra, apagar) e todas as rotas
`/backend/v1/*` com logins (ids e `church_id` da igreja B no corpo e na URL; procura textos da B
na resposta e compara os dados da B antes e depois). Rodado em 31/12/2026: 81 coleções e 102
rotas, nada vazou depois da PR da migração 0123.

Rode antes de liberar o sistema para outra igreja e depois de mudanças em regras ou rotas.

```bash
# PocketBase 0.40.x, banco vazio só para o teste
pocketbase migrate up --dir=/tmp/xt/data --migrationsDir=pocketbase/migrations
pocketbase superuser upsert rt@example.com RedTeam-Local-123 --dir=/tmp/xt/data
# hooks com .pb.js numa pasta à parte
mkdir -p /tmp/xt/hooks && for f in pocketbase/hooks/*.js; do cp "$f" "/tmp/xt/hooks/$(basename "${f%.js}").pb.js"; done
cp -r pocketbase/hooks/lib /tmp/xt/hooks/lib
LOUVORFLOW_ADMIN_IPS=127.0.0.1 LOUVORFLOW_MFA=off pocketbase serve --http=127.0.0.1:8098 \
  --dir=/tmp/xt/data --hooksDir=/tmp/xt/hooks --migrationsDir=pocketbase/migrations &

python3 scripts/seguranca/isolamento_seed.py      # igrejas A e B, masterA, membroA, masterB
python3 scripts/seguranca/isolamento_fill.py      # 1 registro por coleção em cada igreja
python3 scripts/seguranca/isolamento_fill.py de-novo
python3 scripts/seguranca/isolamento_fill_banco.py
python3 scripts/seguranca/isolamento_attack.py masterA
python3 scripts/seguranca/isolamento_attack.py membroA
python3 scripts/seguranca/isolamento_routes.py masterA
```

Rotas novas: atualize `routes.txt` (uma por linha, `MÉTODO, /caminho`), por exemplo com
`grep -hzoP "routerAdd\(\s*['\"][A-Z]+['\"],\s*['\"][^'\"]+['\"]" pocketbase/hooks/*.js`.
Algumas coleções o `fill` não consegue criar pela API (hooks exigem dados certos); elas entram
direto no banco, só para o teste (`isolamento_fill_banco.py`).
