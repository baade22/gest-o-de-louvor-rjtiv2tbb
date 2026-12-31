"""Acha referências bíblicas no que foi falado: "Jeremias capítulo dois, do um ao treze".

O reconhecimento (Vosk) escreve números por extenso e sem pontuação; o Whisper usa dígitos.
Só nomes completos dos livros contam (abreviações como "at", "os", "jo" são palavras comuns),
e é preciso ouvir o capítulo. O resultado vira uma sugestão no painel; quem abre é o operador.
"""
from __future__ import annotations

import re
import unicodedata

import biblia as bb

UNIDADES = {'zero': 0, 'um': 1, 'uma': 1, 'dois': 2, 'duas': 2, 'tres': 3, 'quatro': 4, 'cinco': 5, 'seis': 6,
            'sete': 7, 'oito': 8, 'nove': 9, 'dez': 10, 'onze': 11, 'doze': 12, 'treze': 13, 'catorze': 14,
            'quatorze': 14, 'quinze': 15, 'dezesseis': 16, 'dezasseis': 16, 'dezessete': 17, 'dezoito': 18,
            'dezenove': 19}
DEZENAS = {'vinte': 20, 'trinta': 30, 'quarenta': 40, 'cinquenta': 50, 'sessenta': 60, 'setenta': 70,
           'oitenta': 80, 'noventa': 90}
CENTENAS = {'cem': 100, 'cento': 100}
ORDINAIS = {'primeiro': 1, 'primeira': 1, 'segundo': 2, 'segunda': 2, 'terceiro': 3, 'terceira': 3,
            'i': 1, 'ii': 2, 'iii': 3}


def _sem_acento(s: str) -> str:
    s = unicodedata.normalize('NFD', s.lower())
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn')


def numeros(tokens: list[str]) -> list[str]:
    """'cento e dezenove' → '119'; 'vinte e um' → '21'. Mantém as outras palavras."""
    out: list[str] = []
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if t in UNIDADES or t in DEZENAS or t in CENTENAS:
            total, j = 0, i
            while j < len(tokens):
                w = tokens[j]
                if w in CENTENAS and total == 0:
                    total += 100
                elif w in DEZENAS and total % 100 == 0:
                    total += DEZENAS[w]
                elif w in UNIDADES and total % 10 == 0 and (total % 100 == 0 or total % 100 >= 20):
                    total += UNIDADES[w]
                elif w == 'e' and j + 1 < len(tokens) and total and (
                        tokens[j + 1] in UNIDADES or tokens[j + 1] in DEZENAS):
                    j += 1
                    continue
                else:
                    break
                j += 1
            out.append(str(total))
            i = j
        else:
            out.append(t)
            i += 1
    return out


def _livros() -> list[tuple[list[str], int]]:
    """Formas faladas de cada livro, como listas de palavras (mais longas primeiro)."""
    formas: list[tuple[list[str], int]] = []
    for n, (_, nome, _) in enumerate(bb.LIVROS, 1):
        palavras = _sem_acento(nome).split()
        if palavras[0] in '123':
            k = int(palavras[0])
            resto = palavras[1:]
            ords = [str(k)] + [o for o, v in ORDINAIS.items() if v == k and len(o) > 3] + (['um'] if k == 1 else [])
            formas += [([o] + resto, n) for o in ords]
        else:
            formas.append((palavras, n))
    formas += [(['salmo'], 19), (['cantares'], 22), (['canticos', 'dos', 'canticos'], 22), (['apocalipse'], 66),
               (['geremias'], 24), (['izaias'], 23), (['ezequias'], 26)]
    return sorted(formas, key=lambda f: -len(f[0]))


FORMAS = _livros()
LIGA = {'capitulo', 'cap', 'versiculo', 'versiculos', 'verso', 'versos', 'do', 'da', 'de', 'no', 'na', 'ao', 'a',
        'ate', 'e', 'o', 'os', 'vers', 'leitura', 'em'}


def achar(texto: str) -> list[str]:
    """Referências ouvidas, no formato do Holyrics: ['Jeremias 2:1-13']."""
    tokens = numeros(re.findall(r'[a-z0-9]+', _sem_acento(texto)))
    achadas: list[str] = []
    i = 0
    while i < len(tokens):
        livro, k = None, 0
        for forma, n in FORMAS:
            if tokens[i:i + len(forma)] == forma:
                # "joao" sozinho depois de "primeira" já foi pego pela forma longa
                livro, k = n, len(forma)
                break
        if not livro:
            i += 1
            continue
        j = i + k
        nums: list[int] = []
        sep: list[str] = []
        pulos = 0
        while j < len(tokens) and len(nums) < 3:
            t = tokens[j]
            if t.isdigit():
                # "capítulo dois, do verso ao treze": o "um" se perdeu → do 1 ao 13
                if len(nums) == 1 and sep and sep[-1] in ('ao', 'ate'):
                    nums.append(1)
                nums.append(int(t))
                pulos = 0
            elif t in LIGA and pulos < 3:
                sep.append(t)
                pulos += 1
            else:
                break
            j += 1
        if not nums:
            i += k
            continue
        cap = nums[0]
        nome = bb.LIVROS[livro - 1][1]
        if cap < 1 or cap > 150:
            i = j
            continue
        if len(nums) == 1:
            ref = f'{nome} {cap}'
        elif len(nums) == 2:
            ref = f'{nome} {cap}:{nums[1]}'
        else:
            a, b = nums[1], nums[2]
            ref = f'{nome} {cap}:{a}-{b}' if b > a else f'{nome} {cap}:{a}'
        achadas.append(ref)
        i = j
    return achadas
