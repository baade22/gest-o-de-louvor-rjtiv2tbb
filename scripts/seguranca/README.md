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

# Teste de permissões dentro da mesma igreja

Na igreja A, cria um usuário para cada perfil restrito (músico, mídia, tesouraria só leitura,
secretaria e uma conta sem nenhuma chave) e confere que cada um só lê, altera, cria e apaga o
que a chave do perfil deixa, em todas as coleções e rotas. Rodado em 31/12/2026: nenhuma
coleção liberada a mais; achados corrigidos na PR (telefone da equipe para qualquer membro,
status de comando e lista de computadores do Holyrics sem chave, aviso de mídia sem chave).

```bash
# depois do seed e dos fills do teste de isolamento
python3 scripts/seguranca/perfis_seed.py
for u in semAcessoA musicoA midiaA tesourariaVerA secretariaA; do
  python3 scripts/seguranca/perfis_attack.py $u   # "A MAIS" tem de ser 0
  python3 scripts/seguranca/perfis_routes.py $u   # confira se o perfil tem a chave do que leu
done
```

`perfis_attack.py` apaga os índices únicos do banco de teste para copiar registros; use só no
banco descartável. O módulo inteiro aparece para quem tem qualquer chave dele (por exemplo,
qualquer `financeiro.*` lê as coleções do financeiro): é o modelo dos perfis, não um vazamento.
