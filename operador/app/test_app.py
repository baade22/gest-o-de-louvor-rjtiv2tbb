"""Testes da Fase 1 sem áudio e sem Holyrics. Rodar: python -m unittest test_app.py"""
import tempfile
import time
import unittest
from pathlib import Path

import apresentacao as apr
import biblia as bb
from operador import Operador


class Referencias(unittest.TestCase):
    def test_formatos(self):
        self.assertEqual(len(bb.referencias('Jeremias 2:1-13')), 13)
        self.assertEqual(bb.referencias('Jr 2.1-3,5'), [(24, 2, 1), (24, 2, 2), (24, 2, 3), (24, 2, 5)])
        self.assertEqual(bb.referencias('Gn 1:1-2 Sl 23'), [(1, 1, 1), (1, 1, 2), (19, 23, None)])
        self.assertEqual(bb.referencias('1 Coríntios 13:4'), [(46, 13, 4)])
        self.assertEqual(bb.referencias('Jo 3:16'), [(43, 3, 16)])
        self.assertEqual(bb.referencias('Jó 1:1'), [(18, 1, 1)])
        self.assertEqual(bb.id_versiculo('43003016'), (43, 3, 16))

    def test_texto_da_biblia_livre(self):
        self.assertIn('fonte', bb.Biblia().texto(24, 2, 13))
        self.assertEqual(len(bb.Biblia().expandir([(19, 23, None)])), 6)


class ReferenciaFalada(unittest.TestCase):
    def test_numeros_por_extenso(self):
        import referencia_falada as rf
        casos = {
            'vamos ler jeremias capítulo dois do um ao treze': ['Jeremias 2:1-13'],
            'jeremias capítulo dois do verso ao treze': ['Jeremias 2:1-13'],
            'primeira coríntios treze versículo quatro': ['1 Coríntios 13:4'],
            'salmo cento e dezenove': ['Salmos 119'],
            'lá em hebreus treze três ele diz': ['Hebreus 13:3'],
            'em mateus vinte e quatro catorze': ['Mateus 24:14'],
            'Jeremias 2, do 1 ao 13': ['Jeremias 2:1-13'],
            'a mim me veio a palavra do senhor dizendo': [],
            'dez reais de oferta': [],
        }
        for frase, esperado in casos.items():
            self.assertEqual(rf.achar(frase), esperado, frase)


class LerApresentacao(unittest.TestCase):
    def test_versiculos_um_por_slide(self):
        ap = apr.ler({'type': 'verse', 'name': 'Jeremias 2:1-13', 'slide_number': 3, 'total_slides': 13}, bb.Biblia())
        self.assertTrue(ap.acompanhavel)
        self.assertEqual((ap.slide, len(ap.slides)), (2, 13))
        self.assertEqual(ap.slides[0].secao, 'Jeremias 2:1')

    def test_dois_versiculos_por_slide(self):
        ap = apr.ler({'type': 'verse', 'name': 'Sl 23:1-6', 'slide_number': 1, 'total_slides': 3}, bb.Biblia())
        self.assertEqual(len(ap.slides), 3)
        self.assertFalse(ap.aviso)

    def test_referencia_desconhecida(self):
        ap = apr.ler({'type': 'verse', 'name': 'xyz', 'slide_number': 1, 'total_slides': 3}, bb.Biblia())
        self.assertFalse(ap.acompanhavel)

    def test_musica_com_slides(self):
        ap = apr.ler({'type': 'song', 'name': 'X', 'slide_number': 1, 'total_slides': 2,
                      'slides': [{'number': 1, 'text': 'a b c', 'slide_description': 'Verso'},
                                 {'number': 2, 'text': 'd e f', 'slide_description': 'Refrão'}]}, bb.Biblia())
        self.assertEqual([s.secao for s in ap.slides], ['VERSO', 'REFRÃO'])


class HolyricsFalso:
    def __init__(self, nome, total):
        self.dados = {'type': 'verse', 'name': nome, 'slide_number': 1, 'total_slides': total}
        self.chamadas = []

    def apresentacao(self):
        return dict(self.dados)

    def ir_para(self, i):
        self.chamadas.append(i)
        self.dados['slide_number'] = i + 1

    def proximo(self):
        self.ir_para(self.dados['slide_number'])

    def anterior(self):
        self.ir_para(self.dados['slide_number'] - 2)


def ler_versiculos(op, h, biblia, ref, versos):
    """Lê os versículos palavra a palavra, como o reconhecimento entregaria."""
    ouvidas = []
    for v in versos:
        for w in biblia.texto(24, 2, v).split():
            ouvidas.append(w)
            op.ouvir(' '.join(ouvidas[-15:]), 0.1)
            op.consultar_holyrics()
            time.sleep(0.002)


class OperadorTeste(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.biblia = bb.Biblia()

    def tearDown(self):
        self.tmp.cleanup()

    def novo(self, modo):
        h = HolyricsFalso('Jeremias 2:1-4', 4)
        op = Operador(h, self.biblia, Path(self.tmp.name) / 'r.jsonl', modo)
        op.consultar_holyrics()
        return h, op

    def test_automatico_avanca_um_por_vez(self):
        h, op = self.novo('automatico')
        ler_versiculos(op, h, self.biblia, 'Jeremias 2:1-4', [1, 2, 3, 4])
        self.assertEqual(h.chamadas, [1, 2, 3])
        self.assertEqual(op.placar['automaticas'], 3)

    def test_observar_nao_mexe_no_holyrics(self):
        h, op = self.novo('observar')
        ler_versiculos(op, h, self.biblia, 'Jeremias 2:1-4', [1, 2, 3])
        self.assertEqual(h.chamadas, [])
        self.assertGreaterEqual(op.placar['sugestoes'], 2)

    def test_observar_conta_acerto_quando_operador_troca(self):
        h, op = self.novo('observar')
        ler_versiculos(op, h, self.biblia, 'Jeremias 2:1-4', [1, 2])
        h.dados['slide_number'] = 2  # operador humano passou para o versículo 2
        op.consultar_holyrics()
        self.assertEqual(op.placar['operador'], 1)
        self.assertEqual(op.placar['acertos'], 1)

    def test_ouve_passagem_e_operador_abre(self):
        h = HolyricsFalso('', 0)
        h.dados = None
        h.abertas = []
        h.apresentacao = lambda: h.dados
        h.abrir_versiculos = lambda ref: h.abertas.append(ref)
        op = Operador(h, self.biblia, Path(self.tmp.name) / 'r.jsonl', 'observar')
        op.REF_ESTAVEL = 0.0
        for _ in range(3):
            op.ouvir('vamos ler jeremias capítulo dois do um ao treze', 0.1)
        self.assertEqual(op.estado()['referencia']['ref'], 'Jeremias 2:1-13')
        op.acao('abrir')
        self.assertEqual(h.abertas, ['Jeremias 2:1-13'])
        self.assertIsNone(op.estado()['referencia'])
        op.ouvir('vamos ler jeremias capítulo dois do um ao treze', 0.1)
        op.ouvir('vamos ler jeremias capítulo dois do um ao treze', 0.1)
        self.assertIsNone(op.estado()['referencia'])  # não oferece de novo logo depois

    def test_pausado_nao_decide(self):
        h, op = self.novo('automatico')
        op.acao('pausar')
        ler_versiculos(op, h, self.biblia, 'Jeremias 2:1-4', [1, 2, 3])
        self.assertEqual(h.chamadas, [])


if __name__ == '__main__':
    unittest.main()
