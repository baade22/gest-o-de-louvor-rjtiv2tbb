"""Transforma o que o Holyrics está apresentando em slides para o motor de decisão."""
from __future__ import annotations

import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'fase0'))
from roteiro import Slide  # noqa: E402

import biblia as bb  # noqa: E402


@dataclass
class Apresentacao:
    chave: str              # muda quando troca a apresentação
    tipo: str               # verse, song, text...
    nome: str
    slide: int              # índice atual (0 = primeiro)
    total: int
    slides: list[Slide] = field(default_factory=list)
    aviso: str = ''         # por que não dá para acompanhar, se for o caso
    bruto: dict = field(default_factory=dict)

    @property
    def acompanhavel(self) -> bool:
        return bool(self.slides) and not self.aviso


def ler(dados: dict | None, biblia: bb.Biblia) -> Apresentacao | None:
    if not dados:
        return None
    tipo = str(dados.get('type') or '')
    nome = str(dados.get('name') or dados.get('reference') or '')
    total = int(dados.get('total_slides') or 0)
    slide = max(0, int(dados.get('slide_number') or 1) - 1)
    chave = f'{tipo}|{dados.get("id") or ""}|{nome}|{total}'
    ap = Apresentacao(chave, tipo, nome, slide, total, bruto=dados)

    if tipo == 'verse':
        refs = bb.referencias(nome)
        if not refs:
            vid = bb.id_versiculo(dados.get('id'))
            refs = [vid] if vid else []
        try:
            versos = biblia.expandir(refs)
        except Exception as e:  # sem internet e sem a pasta da Bíblia
            ap.aviso = f'não consegui ler o texto da Bíblia: {e}'
            return ap
        if not versos:
            ap.aviso = f'não entendi a referência "{nome}"'
            return ap
        textos = [(v, biblia.texto(*v)) for v in versos]
        if total and len(textos) != total:
            if len(textos) > total:  # vários versículos por slide
                k = math.ceil(len(textos) / total)
                grupos = [textos[i:i + k] for i in range(0, len(textos), k)]
                if len(grupos) != total:
                    ap.aviso = f'{len(textos)} versículos em {total} slides: não sei dividir'
                    return ap
                textos = [(g[0][0], ' '.join(t for _, t in g)) for g in grupos]
            else:
                ap.aviso = f'{len(textos)} versículos, mas o Holyrics mostra {total} slides'
                return ap
        ap.slides = [Slide(i + 1, t, bb.Biblia.nome(*v)) for i, (v, t) in enumerate(textos)]
        ap.total = total or len(ap.slides)
        return ap

    lista = dados.get('slides') or []
    if lista:
        ap.slides = [Slide(int(s.get('number') or i + 1), str(s.get('text') or ''),
                           str(s.get('slide_description') or '').upper() or f'PARTE {i + 1}')
                     for i, s in enumerate(lista)]
        ap.total = total or len(ap.slides)
        if not any(s.texto.strip() for s in ap.slides):
            ap.aviso = 'slides sem texto'
    else:
        ap.aviso = 'o Holyrics não mandou os slides desta apresentação'
    return ap
