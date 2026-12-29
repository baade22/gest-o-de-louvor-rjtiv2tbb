#!/usr/bin/env python3
"""Holyrics de mentira, para testar o Operador sem a igreja.

  python simulador.py --referencia "Jeremias 2:1-13"

Responde em http://127.0.0.1:8091/api/... como o API Server do Holyrics:
GetCurrentPresentation, ActionGoToIndex, ActionNext, ActionPrevious, ShowVerse.
Para simular um operador humano no modo "Só observar", use --teste-operador no operador.py.
"""
from __future__ import annotations

import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import biblia as bb


class Estado:
    def __init__(self, nome: str, total: int, velocidade: float):
        self.nome, self.total, self.slide = nome, total, 0
        self.t0 = time.time()
        self.velocidade = velocidade
        self.trava = threading.Lock()
        self.log: list[str] = []

    def ir(self, i: int, quem: str):
        with self.trava:
            i = max(0, min(self.total - 1, i))
            if i != self.slide:
                self.log.append(f'{(time.time() - self.t0) * self.velocidade:7.1f}s {quem}: {self.slide + 1} → {i + 1}')
                print(self.log[-1], flush=True)
            self.slide = i


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument('--referencia', default='Jeremias 2:1-13', help='passagem já aberta; "" = nada na tela')
    p.add_argument('--porta', type=int, default=8091)
    p.add_argument('--velocidade', type=float, default=1.0)
    a = p.parse_args(argv)
    total = len(bb.Biblia().expandir(bb.referencias(a.referencia))) if a.referencia else 0
    est = Estado(a.referencia, total, a.velocidade)

    class H(BaseHTTPRequestHandler):
        def log_message(self, *x):
            pass

        def do_POST(self):
            acao = self.path.split('?')[0].removeprefix('/api/')
            n = int(self.headers.get('Content-Length') or 0)
            corpo = json.loads(self.rfile.read(n) or b'{}')
            dados = None
            if acao == 'GetCurrentPresentation' and not est.nome:
                dados = None
            elif acao == 'GetCurrentPresentation':
                dados = {'id': 'v1', 'type': 'verse', 'name': est.nome, 'slide_number': est.slide + 1,
                         'total_slides': est.total, 'slide_type': 'default'}
            elif acao == 'ActionGoToIndex':
                est.ir(int(corpo.get('index', 0)), 'Operador automático')
            elif acao == 'ShowVerse':
                ref = corpo.get('references') or ''
                n = len(bb.Biblia().expandir(bb.referencias(ref)))
                with est.trava:
                    est.nome, est.total, est.slide = ref, max(1, n), 0
                print(f'  abriu "{ref}" ({n} slides)', flush=True)
            elif acao == 'ActionNext':
                est.ir(est.slide + 1, 'botão Próximo')
            elif acao == 'ActionPrevious':
                est.ir(est.slide - 1, 'botão Anterior')
            else:
                r = json.dumps({'status': 'error', 'error': f'ação {acao} não simulada'}).encode()
                self.send_response(200); self.end_headers(); self.wfile.write(r)
                return
            r = json.dumps({'status': 'ok', 'data': dados}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(r)

    srv = ThreadingHTTPServer(('127.0.0.1', a.porta), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    print(f'Holyrics simulado em http://127.0.0.1:{a.porta} com "{a.referencia}" ({total} slides)', flush=True)
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
