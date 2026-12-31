"""Texto dos versículos para comparar com o que é lido.

A API do Holyrics não devolve o texto do versículo em apresentação, só o nome (a referência)
e o slide atual. Por isso o texto vem da Bíblia Livre (CC BY 4.0), a mesma do app da igreja:
da pasta public/biblia/blivre do repositório ou, se não estiver aqui, do site
(https://gestao.ibmaldeia.com.br/biblia/blivre/). A tradução lida no culto pode ser outra
(ARA, NVI...): o motor tolera, porque compara palavras parecidas e a ordem dos versículos.
No teste com a live de 27/12/2026 (ARA lida, Bíblia Livre comparada) o Vosk acertou 11 de 12
trocas, contra 12 de 12 com o texto exato.
"""
from __future__ import annotations

import json
import re
import unicodedata
import urllib.request
from pathlib import Path

# (código do arquivo, nome, abreviação) na ordem do Holyrics (livro 1 = Gênesis ... 66 = Apocalipse)
LIVROS = [
    ('GEN', 'Gênesis', 'Gn'), ('EXO', 'Êxodo', 'Êx'), ('LEV', 'Levítico', 'Lv'), ('NUM', 'Números', 'Nm'),
    ('DEU', 'Deuteronômio', 'Dt'), ('JOS', 'Josué', 'Js'), ('JDG', 'Juízes', 'Jz'), ('RUT', 'Rute', 'Rt'),
    ('1SA', '1 Samuel', '1Sm'), ('2SA', '2 Samuel', '2Sm'), ('1KI', '1 Reis', '1Rs'), ('2KI', '2 Reis', '2Rs'),
    ('1CH', '1 Crônicas', '1Cr'), ('2CH', '2 Crônicas', '2Cr'), ('EZR', 'Esdras', 'Ed'), ('NEH', 'Neemias', 'Ne'),
    ('EST', 'Ester', 'Et'), ('JOB', 'Jó', 'Jó'), ('PSA', 'Salmos', 'Sl'), ('PRO', 'Provérbios', 'Pv'),
    ('ECC', 'Eclesiastes', 'Ec'), ('SOL', 'Cânticos', 'Ct'), ('ISA', 'Isaías', 'Is'), ('JER', 'Jeremias', 'Jr'),
    ('LAM', 'Lamentações', 'Lm'), ('EZE', 'Ezequiel', 'Ez'), ('DAN', 'Daniel', 'Dn'), ('HOS', 'Oseias', 'Os'),
    ('JOE', 'Joel', 'Jl'), ('AMO', 'Amós', 'Am'), ('OBA', 'Obadias', 'Ob'), ('JON', 'Jonas', 'Jn'),
    ('MIC', 'Miqueias', 'Mq'), ('NAH', 'Naum', 'Na'), ('HAB', 'Habacuque', 'Hc'), ('ZEP', 'Sofonias', 'Sf'),
    ('HAG', 'Ageu', 'Ag'), ('ZEC', 'Zacarias', 'Zc'), ('MAL', 'Malaquias', 'Ml'), ('MAT', 'Mateus', 'Mt'),
    ('MAR', 'Marcos', 'Mc'), ('LUK', 'Lucas', 'Lc'), ('JOH', 'João', 'Jo'), ('ACT', 'Atos', 'At'),
    ('ROM', 'Romanos', 'Rm'), ('1CO', '1 Coríntios', '1Co'), ('2CO', '2 Coríntios', '2Co'), ('GAL', 'Gálatas', 'Gl'),
    ('EPH', 'Efésios', 'Ef'), ('PHI', 'Filipenses', 'Fp'), ('COL', 'Colossenses', 'Cl'),
    ('1TH', '1 Tessalonicenses', '1Ts'), ('2TH', '2 Tessalonicenses', '2Ts'), ('1TI', '1 Timóteo', '1Tm'),
    ('2TI', '2 Timóteo', '2Tm'), ('TIT', 'Tito', 'Tt'), ('PHM', 'Filemom', 'Fm'), ('HEB', 'Hebreus', 'Hb'),
    ('JAM', 'Tiago', 'Tg'), ('1PE', '1 Pedro', '1Pe'), ('2PE', '2 Pedro', '2Pe'), ('1JO', '1 João', '1Jo'),
    ('2JO', '2 João', '2Jo'), ('3JO', '3 João', '3Jo'), ('JUD', 'Judas', 'Jd'), ('REV', 'Apocalipse', 'Ap'),
]
EXTRA = {'genesis': 1, 'exodo': 2, 'cantares': 22, 'canticos dos canticos': 22, 'cantico dos canticos': 22,
         'eclesiastico': None, 'apoc': 66, 'sm': 19, 'salmo': 19, 'jo': 43, 'job': 18}

PASTA_REPO = Path(__file__).resolve().parents[2] / 'public' / 'biblia' / 'blivre'
URL_SITE = 'https://gestao.ibmaldeia.com.br/biblia/blivre/'


def _chave(s: str) -> str:
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = re.sub(r'(?<=\d)\s+', '', s)  # "1 samuel" → "1samuel"
    return re.sub(r'[^a-z0-9 ]', '', s).strip()


_NOMES: dict[str, int] = {}
for _i, (_c, _n, _a) in enumerate(LIVROS, 1):
    _NOMES[_chave(_n)] = _i
    _NOMES[_chave(_a)] = _i
for _k, _v in EXTRA.items():
    if _v:
        _NOMES.setdefault(_chave(_k), _v)
# "Jó" e "Jo" (João) ficam iguais sem acento: "jo" sozinho é João, como no Holyrics; Jó = "jó"/"job".
_NOMES['jo'] = 43


def _livro(nome: str) -> int | None:
    if nome.strip().lower() in ('jó', 'jó.'):
        return 18
    k = _chave(nome)
    if k in _NOMES:
        return _NOMES[k]
    cands = [v for n, v in _NOMES.items() if len(k) >= 3 and n.startswith(k)]
    return cands[0] if len(set(cands)) == 1 else None


REF = re.compile(r'((?:[123]\s*)?[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\. ]*?)\s*(\d+)(?:\s*[:\.,]\s*([\d\-–, ]+))?', re.U)


def referencias(texto: str) -> list[tuple[int, int, int | None]]:
    """'Jeremias 2:1-13' / 'Jr 2.1-3,5' / 'Gn 1:1-3 Sl 23' → [(livro, capítulo, versículo|None)].

    Versículo None = capítulo inteiro.
    """
    saida: list[tuple[int, int, int | None]] = []
    for m in REF.finditer(texto or ''):
        livro = _livro(m.group(1))
        if not livro:
            continue
        cap = int(m.group(2))
        if not m.group(3):
            saida.append((livro, cap, None))
            continue
        for parte in re.split(r'\s*,\s*', m.group(3).strip()):
            if not parte:
                continue
            a, _, b = parte.replace('–', '-').partition('-')
            if not a.strip().isdigit():
                continue
            ini = int(a)
            fim = int(b) if b.strip().isdigit() else ini
            saida += [(livro, cap, v) for v in range(ini, max(ini, fim) + 1)]
    return saida


def id_versiculo(id_: str) -> tuple[int, int, int] | None:
    """'24002001' (LLCCCVVV, formato do Holyrics) → (24, 2, 1)."""
    s = str(id_ or '')
    if re.fullmatch(r'\d{8}', s):
        return int(s[:2]), int(s[2:5]), int(s[5:])
    return None


class Biblia:
    def __init__(self, pasta: Path | None = None, url: str = URL_SITE):
        self.pasta = pasta or PASTA_REPO
        self.url = url
        self._cache: dict[int, list[list[str]]] = {}

    def _livro(self, n: int) -> list[list[str]]:
        if n not in self._cache:
            codigo = LIVROS[n - 1][0]
            arq = self.pasta / f'{codigo}.json'
            if arq.exists():
                dados = json.loads(arq.read_text(encoding='utf-8'))
            else:
                with urllib.request.urlopen(self.url + codigo + '.json', timeout=10) as r:
                    dados = json.loads(r.read().decode('utf-8'))
            self._cache[n] = dados
        return self._cache[n]

    def texto(self, livro: int, cap: int, vers: int) -> str:
        caps = self._livro(livro)
        try:
            return re.sub(r'[\[\]]', '', caps[cap - 1][vers - 1])
        except IndexError:
            return ''

    def expandir(self, refs: list[tuple[int, int, int | None]]) -> list[tuple[int, int, int]]:
        out = []
        for livro, cap, v in refs:
            if v is None:
                n = len(self._livro(livro)[cap - 1]) if cap <= len(self._livro(livro)) else 0
                out += [(livro, cap, k) for k in range(1, n + 1)]
            else:
                out.append((livro, cap, v))
        return out

    @staticmethod
    def nome(livro: int, cap: int, v: int) -> str:
        return f'{LIVROS[livro - 1][1]} {cap}:{v}'
