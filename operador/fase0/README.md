# Operador – Fase 0: o reconhecimento de voz acompanha os slides?

Antes de construir o **Operador** (programa no PC da igreja que ouve a mesa e troca os slides
do Holyrics sozinho), este teste responde à pergunta que decide se vale continuar:
**com o som real da igreja, o reconhecimento acerta os slides, sem trocas erradas e sem atraso?**

Tudo roda no computador, sem internet durante o teste e sem custo por uso.
A internet só é usada na primeira vez, para baixar os modelos (Vosk ~30 MB, Whisper small ~480 MB).

## O que o teste faz

1. Lê do vídeo da live só os trechos que você indicar (músicas e leituras).
2. Divide cada letra em slides **igual ao LouvorFlow manda ao Holyrics** (2 linhas por slide em
   cada seção; na leitura, um versículo por slide).
3. Passa o áudio por cada motor **como se fosse ao vivo**: o atraso de processamento do seu
   computador entra na conta.
4. O mesmo motor de decisão que o Operador usaria (`seguidor.py`) escolhe o slide a cada momento:
   prefere o atual e o próximo, espera a volta ao refrão depois de uma estrofe, não troca na dúvida
   e, no modo padrão, **antecipa** (troca ao ouvir o fim do slide, como um operador).
5. Gera `resultado/relatorio.html`: barras com o slide na tela ao longo do tempo para cada motor,
   a lista de trocas com o que foi ouvido e o áudio para conferir cada momento.

Motores comparados (padrão: os três primeiros):

| Nome | O que é |
|---|---|
| `vosk` | Vosk pequeno, leve, responde enquanto a pessoa canta |
| `vosk-letra` | Vosk só com as palavras da letra (menos erro, mas pode "forçar" palavras) |
| `whisper-small` | Whisper small, recebe a letra como dica |
| `whisper-small-sem-dica` | Mostra se a dica faz o Whisper "inventar" a letra no instrumental |
| `whisper-base`, `whisper-medium`, `whisper-turbo` | Mais leve / mais pesados |
| `vosk-grande` | Vosk de 1,6 GB |

## Como rodar (Mac)

```bash
cd operador/fase0
./preparar.sh                 # cria .venv e instala (uma vez)
source .venv/bin/activate
cp exemplo-roteiro.txt roteiro.txt   # e edite com os trechos da live
python fase0.py slides roteiro.txt   # confere os slides numerados
python fase0.py testar ~/Downloads/live.mp4 roteiro.txt
open resultado/relatorio.html
```

Outros motores: `--motores vosk,whisper-small,whisper-turbo`. Sem antecipar: `--sem-antecipar`.

Depois de mudar o `seguidor.py` ou as marcas, não precisa rodar os motores de novo:
`python fase0.py testar live.mp4 roteiro.txt --reavaliar` usa o que foi ouvido (salvo em
`resultado/leituras/`) e só refaz as decisões e o relatório, em segundos.

## O roteiro

Veja `exemplo-roteiro.txt`. Cada trecho começa com `== MÚSICA: nome` ou `== LEITURA: referência`,
seguido de `inicio:` e `fim:` (tempo no vídeo) e da letra como está no LouvorFlow (com os rótulos
`[VERSO 1]`, `[REFRÃO]`...).

**Marcas (opcional, recomendado):** `marcas: 12:31=1 12:45=2 ...` diz quando cada slide apareceu
na live. Com elas o relatório dá a nota de verdade: % do tempo com o slide certo, trocas certas,
trocas erradas e atraso médio (negativo = trocou antes, o que é bom até ~2 s).
Sem marcas, o relatório mostra as trocas para você conferir ouvindo.

## Como ler o resultado

- **Bom sinal:** quase todas as trocas certas, poucas erradas, atraso entre −2 s e +1 s e
  processamento abaixo de 1x (mais rápido que o tempo real).
- **Louvor com a banda toda é o teste difícil.** Se falhar só aí, repetir com a voz isolada pela
  X32 (saída USB) antes de desistir.
- Processamento acima de 1x significa que o computador não acompanha: usar um modelo menor.

## Primeiro resultado: live de 27/12/2026 (Culto de Missões)

Áudio da live com a banda toda; referência marcada a partir da transcrição completa (Whisper
medium, palavra por palavra). Servidor de 4 núcleos, só CPU.

| Trecho | Melhor motor | Tempo com slide certo | Trocas certas | Erradas | Atraso |
|---|---|---|---|---|---|
| Leitura (Jeremias 2:1-13) | Vosk pequeno | 93% | 12/12 | 0 | −0,3 s |
| Leitura | Whisper base | 92% | 12/12 | 0 | +0,6 s |
| Música "Quem é como nosso Deus" | Whisper small com a letra | 74% | 20/23 | 11 | +1,7 s |
| Música "Jesus é o centro" | Whisper small com a letra | 73% | 8/15 | 10 | +3,3 s |

- **Leitura bíblica: pronta para a Fase 1.** Até o Vosk pequeno (31 MB, 0,2x do tempo real) acerta tudo.
- **Louvor com a banda:** o Vosk não entende canto (9–12%). O Whisper entende, mas só com a
  letra como dica (sem dica cai para 21–48%) e ainda erra umas 10 trocas por música, em
  parte porque a dica às vezes faz ele "ouvir" a letra no instrumental. Serve para "só observar";
  troca automática pede voz isolada pela X32 e/ou modelo maior.
- Whisper small levou 0,5x do tempo real aqui; num Mac com chip M deve sobrar.
- Ajustes que vieram desta live: não antecipar entre seções (o louvor repete refrão e ponte
  sem aviso); linha repetida dentro do slide não conta como "fim do slide"; palavras precisam
  estar quase juntas no slide; o fim do slide que acabou de sair não provoca nova troca;
  salto fora da ordem precisa durar 1 s e ter nota maior; repetir a seção não é salto.

## Arquivos

- `fase0.py` – linha de comando
- `roteiro.py` – lê o roteiro e gera os slides
- `seguidor.py` – motor de decisão (o coração do futuro Operador)
- `motores.py` – áudio, Vosk e Whisper simulando o ao vivo
- `relatorio.py` – notas e HTML
- `test_fase0.py` – testes sem áudio (`python -m unittest test_fase0.py`)
