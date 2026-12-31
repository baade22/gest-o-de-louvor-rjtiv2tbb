# Instalador e atualização automática do LouvorFlow Agent

Objetivo (pedido do Pedro, 31/12/2026): a igreja baixa o Agent **uma vez**, como um aplicativo,
e ele fica para sempre no computador do Holyrics: abre sozinho quando o Windows liga, sem janela,
e se atualiza sozinho conforme publicamos versões novas em produção.

## Para quem instala (igreja)

1. LouvorFlow → Configurações → Integrações → Holyrics → **Baixar instalador (Windows)**.
2. Abrir `LouvorFlow-Agent-Setup.exe`. Não pede administrador. Como o instalador ainda não tem
   certificado de assinatura de código, o Windows pode mostrar "O Windows protegeu o computador":
   clicar em **Mais informações → Executar assim mesmo**.
3. Na última tela, abrir o painel (`http://127.0.0.1:8765`), colar o token do Holyrics e
   conectar com o código de 6 dígitos. Só na primeira vez (se o Agent antigo do .zip estava em
   `C:\LouvorFlow-Agent`, na Área de Trabalho ou em Downloads, a configuração é aproveitada).

Depois disso não há mais nada para fazer: ligou o computador, o Agent está rodando.
Menu Iniciar → LouvorFlow tem: Painel, Abrir o Agent (se alguém fechou), Registros, Desinstalar.

## Como funciona

```
%LOCALAPPDATA%\LouvorFlow\Agent\
  LouvorFlow Agent.exe   Node.js 22 oficial, marcado como programa sem janela
  boot.cjs               arranque: nunca muda; acha a versão atual
  atual.json             { versao, anterior, emTeste }
  instalacao.json        { saasUrl, versaoInstalada }  ← endereço do ambiente que gerou o instalador
  versoes\0.0.52\        launcher.cjs (atualizador) + agent.mjs (o Agent num arquivo só)
  dados\                 agent.config.json, tools\ (yt-dlp/ffmpeg), logs\ (14 dias)
```

- Abre com o Windows pela chave `HKCU\...\Run` (só o usuário que instalou).
- `launcher.cjs` abre o Agent, reabre se cair e, 30 s depois de ligar e a cada ~30 min, lê
  `<saasUrl>/agent/manifest.json`.
- O manifesto é gerado no build do site (`construir.mjs`, no `prebuild`). Como o merge na main
  publica só no **teste**, o PC instalado pela produção só recebe a versão nova quando rodamos
  **Publicar em produção**. Um PC instalado pelo site do teste segue o teste.
- Versão nova: baixa por HTTPS do mesmo servidor, confere tamanho e SHA-256 de cada arquivo
  (e a assinatura Ed25519, se a versão instalada tiver chave), pede ao Agent para terminar o
  comando em andamento (até 5 min) e troca. A troca leva ~1 s; comandos novos esperam na fila.
- Se a versão nova cair 3 vezes ao abrir (ou não ficar 5 min de pé em 3 aberturas), volta para a
  anterior sozinho e marca a versão em `dados\versoes-com-falha.json` para não tentar de novo.
- O próprio atualizador também é atualizado (vem junto em cada versão). Só `boot.cjs` e o
  `node.exe` ficam como foram instalados.
- Se o Agent antigo (.zip) estiver aberto, a porta 8765 está ocupada: o Agent novo não começa a
  buscar comandos (evita dois Agents executando o mesmo comando) e tenta de novo a cada 30 s.

Segurança: nada escuta fora do 127.0.0.1 (painel 8765; 8764 é só a trava de "um por computador"),
nada roda como administrador, o servidor de atualização é sempre o do instalador.

## Assinatura das atualizações (recomendado antes de oferecer a outras igrejas)

Sem chave, a proteção é HTTPS + SHA-256 publicado no mesmo servidor: quem invadir o servidor do
site poderia publicar um Agent falso. Com a chave, o PC só aceita o que foi assinado no GitHub:

1. Gerar a chave (uma vez): `openssl genpkey -algorithm ed25519 -out agent-update.pem`
2. GitHub → Settings → Secrets and variables → Actions → New repository secret
   `AGENT_UPDATE_PRIVATE_KEY` com o conteúdo do arquivo. Guardar o arquivo fora do repositório.
3. Na próxima publicação o manifesto sai assinado e a chave pública vai junto da versão. Depois
   que um PC recebe uma versão com chave, ele passa a recusar atualização sem assinatura válida.

## Gerar localmente

```bash
pnpm install
node agent/instalador/construir.mjs                         # só manifesto + public/agent/
LOUVORFLOW_SETUP=1 LOUVORFLOW_SETUP_URL=https://teste.ibmaldeia.com.br \
  node agent/instalador/construir.mjs                       # + public/LouvorFlow-Agent-Setup.exe
```

Precisa de `makensis` (pacote `nsis`) e `unzip`. O Node.js para Windows é baixado de nodejs.org e
conferido pelo `SHASUMS256.txt` oficial (versão em `NODE_VERSAO`).

## Próximos passos

- **Operador (troca de slides pela voz):** depois do merge da PR #135, entra como segundo
  componente: o atualizador baixa uma vez Python embutido + Vosk + modelo pt (~100 MB) e mantém o
  código do Operador atualizado, trocando só quando o Holyrics não estiver mostrando nada.
- Ícone próprio no executável e certificado de assinatura de código (tira o aviso do Windows; pago).
- Mac (LaunchAgent), se alguma igreja usar Holyrics no Mac.
