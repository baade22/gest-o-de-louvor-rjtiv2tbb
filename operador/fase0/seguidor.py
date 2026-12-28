"""Motor de decisão: dado o que o reconhecimento ouviu por último, qual slide deve estar na tela.

É a mesma lógica que o Operador usaria ao vivo. Regras:
- compara as últimas palavras ouvidas com cada slide, dando mais peso às mais recentes;
- prefere o slide atual e o próximo; refrão e início de seção pesam um pouco menos;
  outros saltos pesam mais e precisam se repetir em duas leituras seguidas;
- na dúvida, não troca;
- não volta ao slide anterior logo depois de trocar (evita "pisca-pisca");
- modo "antecipar": quando ouve o fim do slide atual, já passa para o próximo,
  como um operador faz (sem antecipar, troca só quando o cantor começa o slide seguinte).
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from functools import lru_cache

from roteiro import Slide


def normalizar(texto: str) -> list[str]:
    t = unicodedata.normalize('NFD', texto.lower())
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    t = re.sub(r'[^a-z0-9]+', ' ', t)
    return t.split()


@lru_cache(maxsize=200_000)
def parecida(a: str, b: str) -> bool:
    if a == b:
        return True
    # Rimas ("forte"/"morte") não contam: erro do reconhecimento quase sempre mantém a 1ª letra.
    if min(len(a), len(b)) < 4 or a[0] != b[0]:
        return False
    return SequenceMatcher(None, a, b).ratio() >= 0.78


@dataclass
class Config:
    janela: int = 8          # quantas palavras recentes comparar
    decaimento: float = 0.85  # peso de cada palavra mais antiga
    minimo: float = 0.5      # semelhança mínima para trocar
    margem: float = 0.12     # quanto o candidato precisa superar o slide atual
    antecipar: bool = True
    fim_palavras: int = 1    # "ouvi o fim do slide" = casou uma das N últimas palavras dele
    bloqueio_volta: float = 5.0  # segundos sem voltar ao slide anterior


def semelhanca(cauda: list[str], slide: list[str], decaimento: float) -> tuple[float, int]:
    """LCS ponderado entre as palavras ouvidas (mais recente no fim) e o texto do slide.

    Devolve (nota 0..1, posição no slide da palavra mais recente que casou, ou -1).
    """
    n, m = len(cauda), len(slide)
    if n == 0 or m == 0:
        return 0.0, -1
    pesos = [decaimento ** (n - 1 - i) for i in range(n)]
    total = sum(pesos)
    # dp[i][j] = (nota, posição da última casada) usando cauda[:i] e slide[:j]
    dp = [[(0.0, -1)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        wi = pesos[i - 1]
        a = cauda[i - 1]
        linha, ant = dp[i], dp[i - 1]
        for j in range(1, m + 1):
            melhor = max(ant[j], linha[j - 1], key=lambda x: x[0])
            if parecida(a, slide[j - 1]):
                cand = (ant[j - 1][0] + wi, j - 1)
                if cand[0] > melhor[0] + 1e-9 or (abs(cand[0] - melhor[0]) <= 1e-9 and cand[1] > melhor[1]):
                    melhor = cand
            linha[j] = melhor
    nota, pos = dp[n][m]
    return nota / total, pos


@dataclass
class Troca:
    t: float          # segundos desde o início do trecho
    slide: int        # número do slide (1..N)
    motivo: str
    ouvido: str       # o que tinha sido ouvido nesse momento
    nota: float


@dataclass
class Seguidor:
    slides: list[Slide]
    cfg: Config = field(default_factory=Config)
    atual: int = 0  # índice; começa no slide 1, como o operador deixa ao abrir a música
    trocas: list[Troca] = field(default_factory=list)
    _pendente: tuple[int, int] | None = None
    _anterior: int | None = None
    _t_troca: float = -1e9

    def __post_init__(self):
        self._tokens = [normalizar(s.texto) for s in self.slides]
        self._inicio_secao = {i for i, s in enumerate(self.slides) if i == 0 or s.secao != self.slides[i - 1].secao}

    def esperado(self) -> int | None:
        """O slide que um operador esperaria depois do atual.

        Normalmente o seguinte. Mas, no fim de uma estrofe que veio depois do refrão,
        espera-se a volta ao refrão (ex.: Verso 1, Refrão, Verso 2 → Refrão).
        """
        i = self.atual
        fim_secao = i + 1 >= len(self.slides) or self.slides[i + 1].secao != self.slides[i].secao
        if fim_secao and not self.slides[i].refrao:
            refroes = [k for k, s in enumerate(self.slides) if s.refrao]
            proximo_e_refrao = i + 1 < len(self.slides) and self.slides[i + 1].refrao
            if refroes and refroes[0] < i and not proximo_e_refrao:
                return refroes[0]
        return i + 1 if i + 1 < len(self.slides) else None

    def _penalidade(self, i: int) -> float:
        d = i - self.atual
        if i == self.esperado():
            return 0.0
        if d in (0, 1):
            return 0.0
        if d == 2:
            return 0.08
        if self.slides[i].refrao or i in self._inicio_secao:
            return 0.08
        return 0.2

    def _trocar(self, t: float, i: int, motivo: str, ouvido: str, nota: float):
        self._anterior, self.atual, self._t_troca = self.atual, i, t
        self._pendente = None
        self.trocas.append(Troca(t, i + 1, motivo, ouvido, round(nota, 3)))

    def ouvir(self, t: float, texto: str) -> None:
        """Chamado a cada leitura do reconhecimento. `texto` = o que foi ouvido recentemente."""
        cauda = normalizar(texto)[-self.cfg.janela:]
        if len(cauda) < 2:
            return
        notas = [semelhanca(cauda, tk, self.cfg.decaimento) for tk in self._tokens]
        ouvido = ' '.join(cauda)
        bloqueado = self._anterior if t - self._t_troca < self.cfg.bloqueio_volta else None
        nota_atual, pos_atual = notas[self.atual]

        ajustadas = []
        for i, (nota, _) in enumerate(notas):
            if i == bloqueado:
                continue
            ajustadas.append((nota - self._penalidade(i), nota, i))
        ajustadas.sort(reverse=True)
        aj, nota, melhor = ajustadas[0]

        if melhor != self.atual and nota >= self.cfg.minimo and aj >= nota_atual + self.cfg.margem:
            salto = melhor - self.atual not in (1, 2) and melhor != self.esperado()
            if not salto or self._pendente == (melhor, 1):
                self._trocar(t, melhor, 'salto' if salto else 'seguinte', ouvido, nota)
                return
            self._pendente = (melhor, 1)
            return
        self._pendente = None

        # Antecipar: ouvi as últimas palavras do slide atual → já mostra o próximo.
        alvo = self.esperado()
        if (
            self.cfg.antecipar
            and alvo is not None
            and melhor == self.atual
            and nota_atual >= self.cfg.minimo
            and pos_atual >= len(self._tokens[self.atual]) - self.cfg.fim_palavras
            and t - self._t_troca > 1.5
            and semelhanca(cauda[-4:], self._tokens[self.atual][-4:], 1.0)[0] >= 0.6
        ):
            self._trocar(t, alvo, 'antecipado', ouvido, nota_atual)


def seguir(slides: list[Slide], leituras: list[tuple[float, str]], cfg: Config | None = None) -> list[Troca]:
    s = Seguidor(slides, cfg or Config())
    for t, texto in leituras:
        s.ouvir(t, texto)
    return s.trocas
