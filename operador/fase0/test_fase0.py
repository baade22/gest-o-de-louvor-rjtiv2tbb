"""Testes do roteiro e do motor de decisão (sem áudio). Rodar: python -m unittest test_fase0.py"""
import unittest

import roteiro as rt
from seguidor import Config, normalizar, seguir

LETRA = """[VERSO 1]
Quando a manhã desperta sobre o mar
Eu levanto a minha voz para te louvar
Teu amor me alcançou no vale escuro
E me trouxe para um lugar seguro
[REFRÃO]
Santo é o teu nome, ó Senhor
Digno de toda honra e louvor
[VERSO 2]
Mesmo quando a noite parece longa
Tua palavra é a luz que me ronda"""


class Roteiro(unittest.TestCase):
    def test_slides_de_duas_linhas_por_secao(self):
        s = rt.slides_musica(LETRA.splitlines())
        self.assertEqual([x.secao for x in s], ['VERSO 1', 'VERSO 1', 'REFRÃO', 'VERSO 2'])
        self.assertTrue(s[2].refrao)
        self.assertEqual(s[1].texto.split('\n')[0], 'Teu amor me alcançou no vale escuro')

    def test_ler_roteiro_com_marcas_e_leitura(self):
        tr = rt.ler('== MÚSICA: Santo\ninicio: 1:00\nfim: 2:00\nmarcas: 1:01=1 1:20=2\n' + LETRA +
                    '\n== LEITURA: João 3\ninício: 1:02:00\nfim: 1:03:00\n16 Porque Deus amou o mundo\n'
                    'de tal maneira\n17 Porque Deus enviou\n')
        self.assertEqual(tr[0].marcas, [(61.0, 1), (80.0, 2)])
        self.assertEqual(tr[1].inicio, 3720)
        self.assertEqual([s.texto for s in tr[1].slides],
                         ['16 Porque Deus amou o mundo de tal maneira', '17 Porque Deus enviou'])

    def test_erros_claros(self):
        with self.assertRaises(ValueError):
            rt.ler('== MÚSICA: X\ninicio: 1:00\n' + LETRA)
        with self.assertRaises(ValueError):
            rt.ler('== MÚSICA: X\ninicio: 1:00\nfim: 2:00\nmarcas: 1:10=9\n' + LETRA)


def cantar(slides, ordem, ruido=None):
    """Simula o reconhecimento: uma palavra a cada 0,4 s, texto recente acumulado."""
    leituras, ouvidas, t = [], [], 0.0
    for n in ordem:
        for w in slides[n - 1].texto.split():
            t += 0.4
            ouvidas.append(ruido.get(w, w) if ruido else w)
            leituras.append((t, ' '.join(ouvidas[-12:])))
        t += 1.5
    return leituras


class Seguidor(unittest.TestCase):
    def setUp(self):
        self.s = rt.slides_musica(LETRA.splitlines())

    def test_normalizar(self):
        self.assertEqual(normalizar('Santo é o teu Nome, ó Senhor!'), ['santo', 'e', 'o', 'teu', 'nome', 'o', 'senhor'])

    def test_segue_a_ordem_e_volta_ao_refrao(self):
        trocas = seguir(self.s, cantar(self.s, [1, 2, 3, 4, 3]))
        # Entre seções não antecipa: troca quando o cantor começa a parte seguinte.
        self.assertEqual([t.slide for t in trocas], [2, 3, 4, 3])
        self.assertEqual([t.motivo for t in trocas], ['antecipado', 'seguinte', 'seguinte', 'seguinte'])

    def test_sem_antecipar_troca_quando_comeca_o_slide(self):
        trocas = seguir(self.s, cantar(self.s, [1, 2, 3]), Config(antecipar=False))
        self.assertEqual([t.slide for t in trocas], [2, 3])
        self.assertTrue(all(t.motivo == 'seguinte' for t in trocas))

    def test_aguenta_palavras_erradas(self):
        ruido = {'desperta': 'de perto', 'alcançou': 'alcançar', 'Digno': 'tino', 'longa': 'lona'}
        trocas = seguir(self.s, cantar(self.s, [1, 2, 3, 4], ruido))
        self.assertEqual([t.slide for t in trocas], [2, 3, 4])

    def test_refrao_repetido_nao_pula_para_a_ponte(self):
        # Como na live de 27/12: refrão (2 slides, o 1º com a linha repetida) cantado 3 vezes.
        slides = rt.slides_musica(['[REFRÃO]', 'Quem é como o nosso Deus?', 'Quem é como o nosso Deus?',
                                   'Poderoso nas batalhas', 'Poderoso pra salvar',
                                   '[PONTE]', 'E Ele reinará para sempre', 'Pra sempre e sempre Ele reinará'])
        trocas = seguir(slides, cantar(slides, [1, 2, 1, 2, 1, 2, 3]))
        self.assertEqual([t.slide for t in trocas], [2, 1, 2, 1, 2, 3])

    def test_nao_troca_com_conversa_que_nao_e_a_letra(self):
        leituras = [(i * 0.5, 'bom dia irmãos vamos ficar de pé para o momento de oração') for i in range(20)]
        self.assertEqual(seguir(self.s, leituras), [])

    def test_rima_nao_conta_como_fim_do_slide(self):
        slides = rt.slides_musica(['[VERSO]', 'Eu confio no teu braço forte', 'Tu venceste o pecado e a morte',
                                   '[REFRÃO]', 'Santo é o teu nome'])
        leituras = [(0.4 * i, ' '.join('eu confio no teu braço forte'.split()[:i])) for i in range(1, 7)]
        self.assertEqual(seguir(slides, leituras), [])


if __name__ == '__main__':
    unittest.main()
