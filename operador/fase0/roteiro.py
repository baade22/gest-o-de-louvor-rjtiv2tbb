"""Lê o roteiro do teste e divide cada trecho em slides, como o LouvorFlow manda ao Holyrics.

Formato do roteiro (texto simples, UTF-8):

    == MÚSICA: Grande é o Senhor
    inicio: 12:30
    fim: 17:10
    marcas: 12:31=1 12:45=2 13:02=3      (opcional: quando cada slide apareceu na live)
    [VERSO 1]
    linha cantada
    linha cantada
    [REFRÃO]
    ...

    == LEITURA: João 3:16-18
    inicio: 45:00
    fim: 46:30
    16 Porque Deus amou o mundo...
    17 Porque Deus enviou o seu Filho...

Música: 2 linhas por slide dentro de cada seção (mesma regra do envio ao Holyrics,
pocketbase/hooks/saas_holyrics_sync_event.js → generateHolyricsSlides).
Leitura: um versículo por slide (linha que começa com número); sem números, uma linha por slide.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

SECTION_PATTERNS = [
    'INTRO', 'INTRODUÇÃO', 'INTRODUCAO', 'VERSO', 'ESTROFE', 'PRIMEIRA PARTE',
    'SEGUNDA PARTE', 'TERCEIRA PARTE', 'QUARTA PARTE', 'PARTE', 'PRÉ-REFRÃO',
    'PRE-REFRAO', 'PRÉ REFRÃO', 'PRE REFRAO', 'REFRÃO', 'REFRAO', 'CORO', 'PONTE',
    'INTERLÚDIO', 'INTERLUDIO', 'INSTRUMENTAL', 'SOLO', 'TAG', 'BREAK', 'FINAL',
    'OUTRO', 'FIM',
]
CHORUS = ('REFRÃO', 'REFRAO', 'CORO')


@dataclass
class Slide:
    numero: int  # 1, 2, 3... como no Holyrics
    texto: str
    secao: str

    @property
    def refrao(self) -> bool:
        s = self.secao.upper()
        return any(s.startswith(c) for c in CHORUS) and not s.startswith(('PRÉ', 'PRE'))


@dataclass
class Trecho:
    tipo: str  # 'musica' ou 'leitura'
    titulo: str
    inicio: float
    fim: float
    slides: list[Slide] = field(default_factory=list)
    marcas: list[tuple[float, int]] = field(default_factory=list)  # (segundos no arquivo, slide)
    linhas: list[str] = field(default_factory=list)

    @property
    def duracao(self) -> float:
        return self.fim - self.inicio


def tempo(texto: str) -> float:
    """'1:02:03' / '12:30' / '75' / '12:30.5' → segundos."""
    partes = texto.strip().split(':')
    if not partes or len(partes) > 3:
        raise ValueError(f'tempo inválido: {texto!r}')
    seg = 0.0
    for p in partes:
        seg = seg * 60 + float(p.replace(',', '.'))
    return seg


def fmt(seg: float) -> str:
    seg = max(0.0, seg)
    h, r = divmod(int(round(seg)), 3600)
    m, s = divmod(r, 60)
    return f'{h}:{m:02d}:{s:02d}' if h else f'{m}:{s:02d}'


def secao(linha: str) -> str | None:
    clean = re.sub(r'^[\s#*=\-_\\\[\](){}]+|[\s#*=\-_\\\[\](){}]+$', '', linha.strip())
    clean = re.sub(r':+$', '', clean).strip().upper()
    if not clean:
        return None
    for p in SECTION_PATTERNS:
        if clean == p or clean.startswith((p + ' ', p + ':', p + '-')) or re.fullmatch(re.escape(p) + r'\d+', clean):
            return clean
    return None


def slides_musica(linhas: list[str]) -> list[Slide]:
    secoes: list[tuple[str, list[str]]] = []
    atual = ('VERSO 1', [])
    for linha in linhas:
        t = linha.strip()
        if not t:
            continue
        nome = secao(t)
        if nome:
            if atual[1]:
                secoes.append(atual)
            atual = (nome, [])
            continue
        atual[1].append(t)
    if atual[1]:
        secoes.append(atual)
    slides: list[Slide] = []
    for nome, ls in secoes:
        for i in range(0, len(ls), 2):
            slides.append(Slide(len(slides) + 1, '\n'.join(ls[i:i + 2]), nome))
    return slides


def slides_leitura(linhas: list[str]) -> list[Slide]:
    ls = [l.strip() for l in linhas if l.strip()]
    if any(re.match(r'^\d+\s', l) for l in ls):
        versos: list[str] = []
        for l in ls:
            if re.match(r'^\d+\s', l) or not versos:
                versos.append(l)
            else:
                versos[-1] += ' ' + l
        ls = versos
    return [Slide(i + 1, l, 'LEITURA') for i, l in enumerate(ls)]


def ler(texto: str) -> list[Trecho]:
    trechos: list[Trecho] = []
    atual: Trecho | None = None
    for n, bruta in enumerate(texto.splitlines(), 1):
        linha = bruta.rstrip()
        if linha.lstrip().startswith('# '):
            continue
        m = re.match(r'^==\s*(M[ÚU]SICA|LEITURA)\s*:\s*(.+)$', linha.strip(), re.I)
        if m:
            atual = Trecho('leitura' if m.group(1).upper() == 'LEITURA' else 'musica', m.group(2).strip(), -1, -1)
            trechos.append(atual)
            continue
        if atual is None:
            if linha.strip():
                raise ValueError(f'linha {n}: comece cada trecho com "== MÚSICA: nome" ou "== LEITURA: referência"')
            continue
        m = re.match(r'^(inicio|início|fim|marcas)\s*:\s*(.*)$', linha.strip(), re.I)
        if m and not atual.linhas:
            chave, valor = m.group(1).lower(), m.group(2)
            if chave.startswith('in'):
                atual.inicio = tempo(valor)
            elif chave == 'fim':
                atual.fim = tempo(valor)
            else:
                for par in re.split(r'[\s,;]+', valor.strip()):
                    if not par:
                        continue
                    t, _, s = par.partition('=')
                    if not s:
                        raise ValueError(f'linha {n}: marca {par!r} deve ser tempo=slide, ex. 12:31=2')
                    atual.marcas.append((tempo(t), int(s)))
            continue
        atual.linhas.append(linha)
    for t in trechos:
        if t.inicio < 0 or t.fim <= t.inicio:
            raise ValueError(f'"{t.titulo}": informe inicio e fim (fim depois do início)')
        t.slides = slides_leitura(t.linhas) if t.tipo == 'leitura' else slides_musica(t.linhas)
        if not t.slides:
            raise ValueError(f'"{t.titulo}": sem texto')
        t.marcas.sort()
        for _, s in t.marcas:
            if not 1 <= s <= len(t.slides):
                raise ValueError(f'"{t.titulo}": marca para o slide {s}, mas só há {len(t.slides)} slides')
    if not trechos:
        raise ValueError('roteiro vazio')
    return trechos
