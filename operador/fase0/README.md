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

## Arquivos

- `fase0.py` – linha de comando
- `roteiro.py` – lê o roteiro e gera os slides
- `seguidor.py` – motor de decisão (o coração do futuro Operador)
- `motores.py` – áudio, Vosk e Whisper simulando o ao vivo
- `relatorio.py` – notas e HTML
- `test_fase0.py` – testes sem áudio (`python -m unittest test_fase0.py`)
