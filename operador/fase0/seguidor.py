"""Motor de decisão: dado o que o reconhecimento ouviu por último, qual slide deve estar na tela.

É a mesma lógica que o Operador usaria ao vivo. Regras:
- compara as últimas palavras ouvidas com cada slide, dando mais peso às mais recentes;
- prefere o slide atual e o próximo; refrão e início de seção pesam um pouco menos;
  outros saltos pesam mais e precisam se repetir em duas leituras seguidas;
- na dúvida, não troca;
- não volta ao slide anterior logo depois de trocar (evita "pisca-pisca");
- modo "antecipar": quando ouve o fim do slide atual, já passa para o próximo da mesma
  seção, como um operador faz. No fim de uma seção não antecipa: o louvor ao vivo repete
  refrão e ponte sem aviso, então espera o cantor começar a parte seguinte
  (teste com a live de 27/12/2026: antecipar entre seções gerava a maioria das trocas erradas).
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
    minimo_salto: float = 0.65  # semelhança mínima para um salto (fora da ordem)
    margem: float = 0.12     # quanto o candidato precisa superar o slide atual
    antecipar: bool = True
    fim_palavras: int = 1    # "ouvi o fim do slide" = casou uma das N últimas palavras dele
    bloqueio_volta: float = 5.0  # segundos sem voltar ao slide anterior
    min_palavras: int = 4    # com menos palavras ouvidas, a nota cai (2 palavras soltas não decidem)
    confirma_salto: float = 1.0  # segundos que um salto precisa se manter (e 2 leituras)
    antecipar_entre_secoes: bool = False


def semelhanca(cauda: list[str], slide: list[str], decaimento: float, min_palavras: int = 1,
               salto_max: int = 2) -> tuple[float, int]:
    """Quanto as palavras ouvidas (mais recente no fim) batem com um trecho seguido do slide.

    Alinhamento local: as palavras casadas precisam estar quase juntas no slide (pula no
    máximo `salto_max` palavras do slide ou da cauda entre uma e outra). Assim "centro de
    todo o meu ser" não casa com "Cristo seja o centro / e todo o meu ser", que tem as
    mesmas palavras espalhadas. Palavras recentes pesam mais.

    Devolve (nota 0..1, posição no slide da última palavra casada, ou -1).
    """
    n, m = len(cauda), len(slide)
    if n == 0 or m == 0:
        return 0.0, -1
    pesos = [decaimento ** (n - 1 - i) for i in range(n)]
    total = sum(decaimento ** k for k in range(max(n, min_palavras)))
    melhor_cel: dict[tuple[int, int], float] = {}
    melhor, pos = 0.0, -1
    for i in range(n):
        for j in range(m):
            if not parecida(cauda[i], slide[j]):
                continue
            ant = 0.0
            for di in range(1, salto_max + 2):
                for dj in range(1, salto_max + 2):
                    v = melhor_cel.get((i - di, j - dj))
                    if v is not None and v > ant:
                        ant = v
            v = ant + pesos[i]
            melhor_cel[(i, j)] = v
            if v > melhor + 1e-9 or (abs(v - melhor) <= 1e-9 and j > pos):
                melhor, pos = v, j
    return melhor / total, pos


def sufixo_unico(tokens: list[str], minimo: int = 4) -> list[str]:
    """O menor final do slide que não aparece antes dentro dele (slide com linha repetida)."""
    for k in range(min(minimo, len(tokens)), len(tokens) + 1):
        suf = tokens[-k:]
        if not any(tokens[i:i + k] == suf for i in range(len(tokens) - k)):
            return suf
    return tokens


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
    _pendente: tuple[int, float] | None = None  # (slide candidato a salto, desde quando)
    _anterior: int | None = None
    _t_troca: float = -1e9

    def __post_init__(self):
        self._tokens = [normalizar(s.texto) for s in self.slides]
        self._fins = [sufixo_unico(tk) for tk in self._tokens]
        self._inicio_secao = {i for i, s in enumerate(self.slides) if i == 0 or s.secao != self.slides[i - 1].secao}
        self._secao_ini = []
        self._ultimo_da_secao = set()
        for i, sl in enumerate(self.slides):
            self._secao_ini.append(i if i in self._inicio_secao else self._secao_ini[-1])
            if i + 1 == len(self.slides) or self.slides[i + 1].secao != sl.secao:
                self._ultimo_da_secao.add(i)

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
        todas = normalizar(texto)
        cauda = todas[-self.cfg.janela:]
        if len(cauda) < 2:
            return
        notas = [semelhanca(cauda, tk, self.cfg.decaimento, self.cfg.min_palavras) for tk in self._tokens]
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

        # Logo depois de trocar, o fim do slide que saiu ainda está sendo ouvido: essas
        # palavras são dele, não motivo para trocar de novo.
        if bloqueado is not None and notas[bloqueado][0] >= nota - 0.05:
            self._pendente = None
            return

        if melhor != self.atual and nota >= self.cfg.minimo and aj >= nota_atual + self.cfg.margem:
            # Repetir a seção (fim do refrão → começo do refrão) é o normal no louvor, não um salto.
            repete_secao = self.atual in self._ultimo_da_secao and melhor == self._secao_ini[self.atual]
            salto = melhor - self.atual not in (1, 2) and melhor != self.esperado() and not repete_secao
            if salto and nota < self.cfg.minimo_salto:
                self._pendente = None
                return
            if not salto:
                self._trocar(t, melhor, 'repete' if repete_secao else 'seguinte', ouvido, nota)
                return
            if self._pendente and self._pendente[0] == melhor:
                if t - self._pendente[1] >= self.cfg.confirma_salto:
                    self._trocar(t, melhor, 'salto', ouvido, nota)
                return
            self._pendente = (melhor, t)
            return
        self._pendente = None

        # Antecipar: ouvi o fim do slide atual → já mostra o próximo.
        alvo = self.esperado()
        if alvo is not None and not self.cfg.antecipar_entre_secoes and (
            alvo != self.atual + 1 or self.slides[alvo].secao != self.slides[self.atual].secao
        ):
            alvo = None
        fim = self._fins[self.atual]
        if (
            self.cfg.antecipar
            and alvo is not None
            and melhor == self.atual
            and nota_atual >= self.cfg.minimo
            and pos_atual >= len(self._tokens[self.atual]) - self.cfg.fim_palavras
            and t - self._t_troca > 1.5
            # o fim do slide inteiro, não só a última palavra (pega linha repetida dentro do slide)
            # (se o final teve de ser alongado por causa de linha repetida, precisa vir quase inteiro)
            and semelhanca(todas[-len(fim):], fim, 1.0, len(fim))[0] >= (0.7 if len(fim) <= 4 else 1 - 0.5 / len(fim))
        ):
            self._trocar(t, alvo, 'antecipado', ouvido, nota_atual)


def seguir(slides: list[Slide], leituras: list[tuple[float, str]], cfg: Config | None = None) -> list[Troca]:
    s = Seguidor(slides, cfg or Config())
    for t, texto in leituras:
        s.ouvir(t, texto)
    return s.trocas
