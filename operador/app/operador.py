#!/usr/bin/env python3
"""Operador (Fase 1): ouve a leitura bíblica e acompanha os versículos no Holyrics.

  python operador.py --holyrics http://192.168.0.10:8091 --token SEU_TOKEN
  python operador.py --listar-entradas

Abre o painel em http://127.0.0.1:8770. Quando ouve uma passagem ("Jeremias capítulo dois, do um
ao treze"), mostra o botão "Abrir Jeremias 2:1-13": quem abre é o operador. Começa em "Só observar": mostra quando trocaria e
compara com o que o operador fez. Em "Automático", só avança a leitura bíblica, um versículo
por vez; voltar, pular e músicas continuam com o operador. Detalhes no README.md.
"""
from __future__ import annotations

import argparse
import json
import queue
import sys
import threading
import time
from dataclasses import asdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent / 'fase0'))

import apresentacao as apr  # noqa: E402
import referencia_falada  # noqa: E402
import biblia as bb  # noqa: E402
from holyrics import Holyrics, HolyricsErro  # noqa: E402
from seguidor import Config, Seguidor  # noqa: E402

VERSAO = '0.1.0'


class Operador:
    def __init__(self, holyrics: Holyrics, biblia: bb.Biblia, registro: Path, modo: str = 'observar',
                 musicas: bool = False):
        self.h = holyrics
        self.biblia = biblia
        self.modo = modo                # observar | automatico
        self.musicas = musicas          # acompanhar músicas também (só observar)
        self.pausado = False
        self.trava = threading.RLock()
        self.ap: apr.Apresentacao | None = None
        self.seg: Seguidor | None = None
        self.ouvido = ''
        self.nivel = 0.0
        self.erro = ''
        self.sugestao: dict | None = None
        self.referencia: dict | None = None  # passagem ouvida, esperando o operador abrir
        self._candidata: tuple[str, float] | None = None
        self._abertas: list[tuple[str, float]] = []  # abertas ou ignoradas há pouco
        self.eventos: list[dict] = []   # últimas trocas/sugestões para o painel
        self.placar = {'operador': 0, 'acertos': 0, 'sugestoes': 0, 'automaticas': 0}
        # Para comparar com o operador: trocas previstas e trocas feitas por ele, ainda sem par.
        self._previstas: list[list] = []   # [t, chave, slide 0-based, já_casou]
        self._feitas: list[list] = []
        self._divergente_desde: float | None = None
        self._esperando: tuple[int, float] | None = None    # troca que nós mandamos
        self.registro = registro
        self.t0 = time.time()
        self.audio_pos: float | None = None

    # ------------------------------------------------------------- registro
    def _log(self, tipo: str, **dados):
        ev = {'t': round(time.time() - self.t0, 2), 'hora': time.strftime('%H:%M:%S'), 'tipo': tipo, **dados}
        if self.audio_pos is not None:
            ev['audio'] = round(self.audio_pos, 1)  # teste com gravação: segundo do arquivo
        with self.registro.open('a', encoding='utf-8') as f:
            f.write(json.dumps(ev, ensure_ascii=False) + '\n')
        if tipo in ('sugestao', 'automatico', 'operador', 'apresentacao', 'erro', 'referencia', 'abriu'):
            self.eventos = (self.eventos + [ev])[-30:]

    # ------------------------------------------------------------- Holyrics
    def consultar_holyrics(self):
        try:
            dados = self.h.apresentacao()
            self.erro = ''
        except HolyricsErro as e:
            if self.erro != str(e):
                self._log('erro', mensagem=str(e))
            self.erro = str(e)
            return
        with self.trava:
            ap = apr.ler(dados, self.biblia)
            if ap is None:
                if self.ap is not None:
                    self._log('apresentacao', nome='(nada na tela)')
                self.ap, self.seg = None, None
                return
            if self.ap is None or ap.chave != self.ap.chave:
                self.ap = ap
                self.seg = Seguidor(ap.slides, Config()) if self._acompanha(ap) else None
                if self.seg:
                    self.seg.atual = min(ap.slide, len(ap.slides) - 1)
                self.sugestao = None
                self._log('apresentacao', nome=ap.nome, tipo_apresentacao=ap.tipo, total=ap.total, aviso=ap.aviso,
                          acompanha=bool(self.seg), bruto={k: v for k, v in dados.items() if k != 'slides'})
                return
            if ap.slide != self.ap.slide:
                nossa = self._esperando and self._esperando[0] == ap.slide and time.time() - self._esperando[1] < 5
                if not nossa:
                    self._operador_trocou(self.ap.slide, ap.slide)
                self._esperando = None
                self.ap.slide = ap.slide
                if self.seg and not nossa and self.modo == 'automatico':
                    self._sincronizar(ap.slide)
            # Só observando, o motor segue a própria previsão; se ficar longe da tela por mais
            # de 8 s (operador pulou, ou o motor se perdeu), volta a seguir a tela.
            if self.seg and self.modo == 'observar':
                if self.seg.atual != self.ap.slide:
                    self._divergente_desde = self._divergente_desde or time.time()
                    if time.time() - self._divergente_desde > 8:
                        self._log('ressincronizado', de=self.seg.atual + 1, para=self.ap.slide + 1)
                        self._sincronizar(self.ap.slide)
                else:
                    self._divergente_desde = None

    def _sincronizar(self, slide: int):
        self.seg._anterior = self.seg.atual
        self.seg.atual = min(slide, len(self.seg.slides) - 1)
        self.seg._t_troca = time.time() - self.t0
        self._divergente_desde = None

    def _acompanha(self, ap: apr.Apresentacao) -> bool:
        return ap.acompanhavel and (ap.tipo == 'verse' or (self.musicas and ap.tipo in ('song', 'text')))

    JANELA = 6.0  # segundos: previsão e troca do operador para o mesmo slide contam como acerto

    def _casar(self, lista: list[list], chave: str, slide: int) -> float | None:
        agora = time.time()
        for item in lista:
            if not item[3] and item[1] == chave and item[2] == slide and agora - item[0] <= self.JANELA:
                item[3] = True
                return agora - item[0]
        return None

    def _operador_trocou(self, de: int, para: int):
        self.placar['operador'] += 1
        chave = self.ap.chave if self.ap else ''
        antes = self._casar(self._previstas, chave, para)  # eu tinha previsto antes dele
        if antes is not None:
            self.placar['acertos'] += 1
        self._feitas = (self._feitas + [[time.time(), chave, para, antes is not None]])[-50:]
        self._log('operador', de=de + 1, para=para + 1, previsto=antes is not None,
                  **({'adiantado_s': round(antes, 1)} if antes is not None else {}))

    # ------------------------------------------------------------- áudio
    REF_VALIDADE = 90.0  # segundos que o botão "Abrir" fica no painel

    REF_ESTAVEL = 1.2    # segundos sem mudar antes de mostrar (a frase ainda está sendo dita)

    def _referencia(self, texto: str):
        agora = time.time()
        if self.referencia and agora - self.referencia['desde'] > self.REF_VALIDADE:
            self.referencia = None
        achadas = referencia_falada.achar(' '.join(texto.split()[-25:]))
        ref = achadas[-1] if achadas else None
        if ref and self._na_tela(ref):
            self._candidata = None
            if self.referencia and self._na_tela(self.referencia['ref']):
                self.referencia = None
            return
        if ref != (self._candidata or (None, 0))[0]:
            self._candidata = (ref, agora) if ref else None
            return
        if not ref or agora - self._candidata[1] < self.REF_ESTAVEL:
            return
        if self.referencia and self.referencia['ref'] == ref:
            return
        if any(r == ref and agora - t < 60 for r, t in self._abertas):
            return  # acabou de ser aberta ou ignorada
        self.referencia = {'ref': ref, 'desde': agora, 'hora': time.strftime('%H:%M:%S')}
        self._log('referencia', ref=ref, ouvido=' '.join(texto.split()[-25:]))

    def _na_tela(self, ref: str) -> bool:
        """A passagem ouvida é do mesmo capítulo que já está na tela (é a leitura em andamento)."""
        if not self.ap or self.ap.tipo != 'verse':
            return False
        a = {(l, c) for l, c, _ in bb.referencias(self.ap.nome)}
        b = {(l, c) for l, c, _ in bb.referencias(ref)}
        return bool(a and b and b <= a)

    def ouvir(self, texto: str, nivel: float, audio_pos: float | None = None):
        with self.trava:
            self.audio_pos = audio_pos
            self.ouvido, self.nivel = texto, nivel
            if not self.pausado:
                self._referencia(texto)
            if self.pausado or not self.seg or not self.ap:
                return
            antes = self.seg.atual
            self.seg.ouvir(time.time() - self.t0, texto)
            if self.seg.atual == antes:
                return
            troca = self.seg.trocas[-1]
            novo = self.seg.atual
            # No automático só avança 1 versículo a partir do que está de fato na tela.
            pode = (self.modo == 'automatico' and self.ap.tipo == 'verse' and novo == self.ap.slide + 1)
            self.placar['sugestoes'] += 1
            depois = self._casar(self._feitas, self.ap.chave, novo)  # o operador foi antes de mim
            if depois is not None:
                self.placar['acertos'] += 1
            self._previstas = (self._previstas + [[time.time(), self.ap.chave, novo, depois is not None]])[-50:]
            self.sugestao = {'slide': novo + 1, 'nome': self.seg.slides[novo].secao, 'motivo': troca.motivo,
                             'hora': time.strftime('%H:%M:%S')}
            if pode:
                try:
                    self.h.ir_para(novo)
                    self._esperando = (novo, time.time())
                    self.ap.slide = novo
                    self.placar['automaticas'] += 1
                    self._log('automatico', de=antes + 1, para=novo + 1, motivo=troca.motivo, ouvido=troca.ouvido)
                except HolyricsErro as e:
                    self._log('erro', mensagem=str(e))
                    self.seg.atual = antes
            else:
                # Só observando (ou passo que o automático não faz): o slide real não mudou. O motor
                # segue com a sua previsão até o operador trocar, quando volta a seguir a tela.
                self._log('sugestao', de=antes + 1, para=novo + 1, motivo=troca.motivo, ouvido=troca.ouvido,
                          modo=self.modo, **({'atrasado_s': round(depois, 1)} if depois is not None else {}))

    # ------------------------------------------------------------- painel
    def estado(self) -> dict:
        with self.trava:
            ap = self.ap
            return {
                'versao': VERSAO, 'modo': self.modo, 'pausado': self.pausado, 'erro': self.erro,
                'nivel': round(self.nivel, 3), 'ouvido': self.ouvido[-160:], 'placar': self.placar,
                'apresentacao': None if not ap else {
                    'nome': ap.nome, 'tipo': ap.tipo, 'slide': ap.slide + 1, 'total': ap.total, 'aviso': ap.aviso,
                    'acompanhando': bool(self.seg),
                    'texto': ap.slides[ap.slide].texto if ap.slides and ap.slide < len(ap.slides) else '',
                    'previsto': (self.seg.atual + 1) if self.seg else None,
                },
                'sugestao': self.sugestao, 'eventos': self.eventos[-12:][::-1],
                'referencia': self.referencia and {'ref': self.referencia['ref'], 'hora': self.referencia['hora']},
            }

    def acao(self, nome: str):
        with self.trava:
            if nome in ('observar', 'automatico'):
                self.modo = nome
            elif nome == 'pausar':
                self.pausado = True
            elif nome == 'continuar':
                self.pausado = False
            elif nome == 'abrir':
                if not self.referencia:
                    return
                ref = self.referencia['ref']
                try:
                    self.h.abrir_versiculos(ref)
                    self.referencia = None
                    self._abertas = (self._abertas + [(ref, time.time())])[-20:]
                    self._log('abriu', ref=ref)
                except HolyricsErro as e:
                    self.erro = str(e)
                    self._log('erro', mensagem=str(e))
                return
            elif nome == 'descartar':
                if self.referencia:
                    self._log('descartou', ref=self.referencia['ref'])
                    self._abertas = (self._abertas + [(self.referencia['ref'], time.time())])[-20:]
                self.referencia = None
            elif nome in ('proximo', 'anterior'):
                try:
                    (self.h.proximo if nome == 'proximo' else self.h.anterior)()
                except HolyricsErro as e:
                    self.erro = str(e)
            else:
                raise ValueError(nome)
            self._log('painel', acao=nome)


# ----------------------------------------------------------------- reconhecimento

def iniciar_audio(op: Operador, args, parar: threading.Event):
    import numpy as np

    import motores  # da fase0: modelo Vosk, leitura de arquivo

    vosk = motores._importar_vosk()
    modelo = vosk.Model(motores._modelo_vosk(motores.VOSK_MODELOS[args.modelo]))
    rec = vosk.KaldiRecognizer(modelo, motores.TAXA)
    blocos: queue.Queue = queue.Queue(maxsize=200)

    if args.arquivo:
        def ler_arquivo():
            audio = motores.carregar_audio(args.arquivo, args.inicio, args.fim or args.inicio + 3600)
            passo = int(0.25 * motores.TAXA)
            t0 = time.time()
            marcas = sorted(args.teste_operador)
            for k in range(0, len(audio), passo):
                if parar.is_set():
                    return
                pos = args.inicio + k / motores.TAXA
                while marcas and marcas[0][0] <= pos:  # "operador humano" do teste troca o slide
                    try:
                        op.h.ir_para(marcas.pop(0)[1] - 1)
                    except HolyricsErro:
                        pass
                blocos.put((args.inicio + (k + passo) / motores.TAXA, audio[k:k + passo]))
                espera = t0 + (k + passo) / motores.TAXA / args.velocidade - time.time()
                if espera > 0:
                    time.sleep(espera)
            blocos.put(None)
        threading.Thread(target=ler_arquivo, daemon=True).start()
    else:
        import sounddevice as sd

        def cb(indata, frames, tempo, status):
            try:
                blocos.put_nowait((None, indata[:, 0].copy()))
            except queue.Full:
                pass
        stream = sd.InputStream(samplerate=motores.TAXA, channels=1, dtype='float32', blocksize=4000,
                                device=args.entrada, callback=cb)
        stream.start()

    gravador = None
    if args.gravar and not args.arquivo:
        import wave
        gravador = wave.open(str(Path(args.registro) / time.strftime('culto-%Y-%m-%d-%H%M.wav')), 'wb')
        gravador.setnchannels(1)
        gravador.setsampwidth(2)
        gravador.setframerate(motores.TAXA)

    historico: list[str] = []
    ultimo_log = 0.0
    while not parar.is_set():
        try:
            bloco = blocos.get(timeout=0.5)
        except queue.Empty:
            continue
        if bloco is None:
            parar.set()
            break
        pos, bloco = bloco
        nivel = float(np.sqrt(np.mean(bloco ** 2))) if len(bloco) else 0.0
        pcm = (np.clip(bloco, -1, 1) * 32767).astype('<i2').tobytes()
        if gravador:
            gravador.writeframes(pcm)
        if rec.AcceptWaveform(pcm):
            historico = (historico + json.loads(rec.Result()).get('text', '').split())[-40:]
            parcial = []
        else:
            parcial = json.loads(rec.PartialResult()).get('partial', '').split()
        texto = ' '.join(w for w in historico + parcial if w != '[unk]')
        op.ouvir(texto[-300:], nivel, pos)
        if time.time() - ultimo_log >= 2 and texto:
            op._log('ouvido', texto=texto[-200:], nivel=round(nivel, 4))
            ultimo_log = time.time()
    if gravador:
        gravador.close()


def iniciar_painel(op: Operador, porta: int):
    html = (AQUI / 'painel.html').read_bytes()

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _json(self, dados, codigo=200):
            corpo = json.dumps(dados, ensure_ascii=False).encode()
            self.send_response(codigo)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def do_GET(self):
            if self.path == '/estado':
                return self._json(op.estado())
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(html)

        def do_POST(self):
            if not self.path.startswith('/acao/'):
                return self._json({'erro': 'não existe'}, 404)
            try:
                op.acao(self.path.removeprefix('/acao/'))
            except ValueError:
                return self._json({'erro': 'ação desconhecida'}, 400)
            self._json(op.estado())

    srv = ThreadingHTTPServer(('127.0.0.1', porta), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def _tempo(t: str) -> float:
    seg = 0.0
    for x in t.split(':'):
        seg = seg * 60 + float(x)
    return seg


def main(argv=None):
    p = argparse.ArgumentParser(description='Operador do LouvorFlow: acompanha a leitura bíblica no Holyrics')
    p.add_argument('--holyrics', default='http://127.0.0.1:8091', help='endereço do API Server do Holyrics')
    p.add_argument('--token', help='token do API Server (com GetCurrentPresentation, ActionGoToIndex, ActionNext, '
                   'ActionPrevious e ShowVerse)')
    p.add_argument('--entrada', help='número ou nome da entrada de áudio (veja --listar-entradas)')
    p.add_argument('--listar-entradas', action='store_true')
    p.add_argument('--modelo', default='pequeno', choices=['pequeno', 'grande'], help='modelo Vosk')
    p.add_argument('--modo', default='observar', choices=['observar', 'automatico'])
    p.add_argument('--musicas', action='store_true', help='acompanhar músicas também (sempre só observando)')
    p.add_argument('--porta', type=int, default=8770)
    p.add_argument('--arquivo', help='teste: usa uma gravação no lugar do microfone')
    p.add_argument('--inicio', type=float, default=0.0, help='teste: segundo do arquivo onde começar')
    p.add_argument('--fim', type=float, default=0.0)
    p.add_argument('--velocidade', type=float, default=1.0, help='teste: 2 = toca a gravação 2x mais rápido')
    p.add_argument('--teste-operador', default='', help='teste: trocas de um operador humano, "1:13:20=2 1:13:38=3" '
                   '(tempo do arquivo), feitas no Holyrics (simulador) no momento certo do áudio')
    p.add_argument('--registro', default=str(AQUI / 'registros'), help='pasta dos registros do culto')
    p.add_argument('--sem-gravar', dest='gravar', action='store_false',
                   help='não grava o áudio (por padrão grava, para refazer testes depois; ~115 MB por hora)')
    args = p.parse_args(argv)

    if args.listar_entradas:
        import sounddevice as sd
        for i, d in enumerate(sd.query_devices()):
            if d['max_input_channels'] > 0:
                print(f'{i:>3}  {d["name"]}  ({d["max_input_channels"]} canais)')
        return
    if not args.token:
        sys.exit('Informe --token (Holyrics → Configurações → API Server).')
    args.teste_operador = [(_tempo(t), int(sl)) for t, _, sl in (x.partition('=') for x in args.teste_operador.split())]
    if args.entrada and args.entrada.isdigit():
        args.entrada = int(args.entrada)

    pasta = Path(args.registro)
    pasta.mkdir(parents=True, exist_ok=True)
    registro = pasta / time.strftime('culto-%Y-%m-%d-%H%M.jsonl')
    op = Operador(Holyrics(args.holyrics, args.token), bb.Biblia(), registro, args.modo, args.musicas)
    parar = threading.Event()
    srv = iniciar_painel(op, args.porta)
    print(f'Operador {VERSAO}. Painel: http://127.0.0.1:{args.porta}  ·  registro: {registro}', flush=True)

    def holyrics_loop():
        while not parar.is_set():
            op.consultar_holyrics()
            time.sleep(0.4)
    threading.Thread(target=holyrics_loop, daemon=True).start()
    try:
        iniciar_audio(op, args, parar)
    except KeyboardInterrupt:
        pass
    finally:
        parar.set()
        srv.shutdown()
        print('Placar:', json.dumps(op.placar, ensure_ascii=False))


if __name__ == '__main__':
    main()
