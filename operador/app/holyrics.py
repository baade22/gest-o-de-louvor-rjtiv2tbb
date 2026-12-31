"""Ponte com a API local do Holyrics (Configurações → API Server).

Ações usadas (documentação: github.com/holyrics/API-Server):
  GetCurrentPresentation  o que está na tela (tipo, nome, slide atual, total e, em música/texto, os slides)
  ActionGoToIndex         vai para um slide (índice começa em 0)
  ActionNext / ActionPrevious
  ShowVerse               abre uma passagem pela referência (botão "Abrir" do painel)

O token precisa ter essas ações liberadas. Fica só neste computador.
"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request


class HolyricsErro(Exception):
    pass


class Holyrics:
    def __init__(self, url: str, token: str, timeout: float = 2.0):
        self.url = url.rstrip('/')
        self.token = token
        self.timeout = timeout

    def chamar(self, acao: str, params: dict | None = None):
        q = urllib.parse.urlencode({'token': self.token})
        req = urllib.request.Request(
            f'{self.url}/api/{acao}?{q}', data=json.dumps(params or {}).encode(),
            headers={'Content-Type': 'application/json'}, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                corpo = r.read().decode('utf-8', 'replace')
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise HolyricsErro(f'sem conexão com o Holyrics em {self.url}: {e}') from e
        try:
            resp = json.loads(corpo) if corpo.strip() else {'status': 'ok'}
        except json.JSONDecodeError as e:
            raise HolyricsErro(f'resposta inesperada do Holyrics: {corpo[:200]}') from e
        if resp.get('status') not in (None, 'ok'):
            raise HolyricsErro(f'{acao}: {resp.get("error") or resp}')
        return resp.get('data')

    def apresentacao(self) -> dict | None:
        return self.chamar('GetCurrentPresentation', {'include_slides': True})

    def ir_para(self, indice: int) -> None:
        self.chamar('ActionGoToIndex', {'index': int(indice)})

    def abrir_versiculos(self, referencias: str) -> None:
        """Abre uma passagem, ex. 'Jeremias 2:1-13' (precisa da permissão ShowVerse no token)."""
        self.chamar('ShowVerse', {'references': referencias})

    def proximo(self) -> None:
        self.chamar('ActionNext')

    def anterior(self) -> None:
        self.chamar('ActionPrevious')
