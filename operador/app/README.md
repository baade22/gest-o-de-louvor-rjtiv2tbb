# Operador – Fase 1: acompanhar a leitura bíblica no Holyrics

Programa que ouve a mesa de som e acompanha os versículos que o Holyrics está mostrando.
Roda no computador (Mac ou PC), sem internet durante o culto e sem custo por uso.

**Por que começar pela leitura:** na Fase 0, com a live de 27/12/2026, o reconhecimento acertou
12 de 12 trocas na leitura de Jeremias 2:1-13, sem nenhuma troca errada. No louvor com a banda
ainda erra demais (ver `../fase0/README.md`).

## Como funciona

1. A cada 0,4 s pergunta ao Holyrics (API Server) o que está na tela.
2. Se for **versículo**, pega a referência (ex.: "Jeremias 2:1-13") e o texto de cada versículo
   na Bíblia Livre. A API do Holyrics não entrega o texto do versículo; a tradução lida pode
   ser outra (ARA, NVI) e o motor tolera: com a ARA lida e a Bíblia Livre comparada, acertou
   12 de 12 trocas, mas com 1 a 5 s de atraso (até 10 s nos versículos mais diferentes).
3. Ouve a entrada de áudio com o **Vosk** (modelo pequeno, 31 MB) e passa o que ouviu para o mesmo
   motor de decisão da Fase 0 (`../fase0/seguidor.py`).
4. **Só observar** (padrão): mostra no painel quando trocaria e compara com o operador
   ("que eu previ"). **Automático:** avança sozinho, mas só a leitura bíblica e só um versículo
   por vez a partir do que está na tela. Voltar, pular e músicas ficam com o operador.
   Se o operador mexer, o Operador passa a seguir a tela.
5. Grava um registro de tudo (`registros/culto-....jsonl`) e, por padrão, o áudio da entrada
   (`.wav`, ~115 MB por hora), para refazer os testes depois com o que aconteceu de verdade.

**Abrir a passagem pela voz:** quando ouve uma referência ("Jeremias capítulo dois, do um ao
treze"), o painel mostra um botão grande **Abrir Jeremias 2:1-13 no Holyrics**; o operador
confirma com um clique (ou Ignorar). Não abre sozinho porque a pregação cita passagens de passagem.
Na live de 27/12: ouviu e abriu "Jeremias 2:1-13" e acompanhou os 13 versículos; em 20 minutos de
fala e pregação sugeriu só 1 passagem (Hebreus 13:3, citada de verdade). Mostra a sugestão depois de
1,2 s sem mudar (a frase ainda está sendo dita) e não repete por 60 s uma passagem aberta ou ignorada.

Painel: http://127.0.0.1:8770 (Só observar, Automático, Pausar, Anterior, Próximo, o que está
ouvindo, a última decisão e o placar do culto).

## No Holyrics

Configurações → API Server: ativar, anotar a porta (padrão 8091) e criar um token com as
permissões **GetCurrentPresentation**, **ActionGoToIndex**, **ActionNext**, **ActionPrevious**
e **ShowVerse** (para o botão Abrir).
Se o Operador rodar em outro computador (ex.: o Mac na mesa de som), os dois precisam estar
na mesma rede e o endereço é o IP do PC do Holyrics.

## Áudio

O melhor é um bus da X32 só com o microfone de quem lê/dirige (sem instrumentos, sem reverb),
saindo pela USB da placa. Para o primeiro teste, serve a interface de 2 canais com esse bus.

## Rodar

```bash
cd operador/app
./preparar.sh
source .venv/bin/activate
python operador.py --listar-entradas
python operador.py --holyrics http://192.168.0.10:8091 --token SEU_TOKEN --entrada 3
```

Opções: `--modo automatico`, `--musicas` (acompanha músicas também, só observando),
`--modelo grande`, `--sem-gravar`.

## Testar sem a igreja

```bash
python simulador.py --referencia "Jeremias 2:1-13" &        # Holyrics de mentira na porta 8091
python operador.py --token x --modo automatico --arquivo live.mp3 --inicio 4370 --fim 4570
# Só observar, com um "operador humano" trocando nos horários marcados:
python operador.py --token x --arquivo live.mp3 --inicio 4370 --fim 4570 \
  --teste-operador "1:13:20=2 1:13:38=3 1:13:53=4"
```

Resultado com a leitura da live de 27/12 (Jeremias 2:1-13, ARA lida, Bíblia Livre comparada):
automático 12 de 12 avanços certos, 0 errados; só observar 12 de 12 previstas.

## Arquivos

- `operador.py` – programa principal (Holyrics, áudio, decisões, painel)
- `holyrics.py` – chamadas ao API Server
- `apresentacao.py` – transforma a apresentação do Holyrics em slides para o motor
- `biblia.py` – referências ("Jr 2.1-13") e texto da Bíblia Livre
- `referencia_falada.py` – acha passagens no que foi falado (números por extenso)
- `painel.html` – painel local
- `simulador.py` – Holyrics de mentira para testes
- `test_app.py` – testes sem áudio (`python -m unittest test_app.py`)

Próximas fases: louvor em "só observar" com a voz isolada, troca automática no louvor,
integração com o LouvorFlow (escala e repertório do culto) e instalador para o PC da igreja.
