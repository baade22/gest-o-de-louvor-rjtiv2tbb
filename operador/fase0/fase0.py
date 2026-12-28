#!/usr/bin/env python3
"""Fase 0 do Operador: testa se o reconhecimento de voz acompanha os slides numa gravação.

Uso:
  python fase0.py slides roteiro.txt
      Mostra os slides numerados (para conferir e para preencher as marcas).

  python fase0.py testar live.mp4 roteiro.txt [--motores vosk,vosk-letra,whisper-small] [--saida resultado]
      Roda cada motor em cada trecho e gera resultado/relatorio.html.

Detalhes no README.md desta pasta.
"""
from __future__ import annotations

import argparse
import re
import sys
import time
from pathlib import Path

import roteiro as rt
from seguidor import Config, seguir


def cmd_slides(args):
    for tr in rt.ler(Path(args.roteiro).read_text(encoding='utf-8')):
        print(f'\n== {tr.titulo} ({rt.fmt(tr.inicio)}–{rt.fmt(tr.fim)}), {len(tr.slides)} slides')
        for s in tr.slides:
            linhas = s.texto.split('\n')
            print(f'  {s.numero:>2} [{s.secao}] {linhas[0]}')
            for l in linhas[1:]:
                print(f'     {" " * (len(s.secao) + 2)} {l}')
        if tr.marcas:
            print('  marcas: ' + ' '.join(f'{rt.fmt(t)}={s}' for t, s in tr.marcas))


def vocabulario(tr: rt.Trecho) -> list[str]:
    palavras = re.findall(r"[\wÀ-ÿ]+", ' '.join([tr.titulo] + [s.texto for s in tr.slides]).lower())
    return [p for p in palavras if not p.isdigit()]


def cmd_testar(args):
    import motores
    from relatorio import html_relatorio, json_resultados, notas

    trechos = rt.ler(Path(args.roteiro).read_text(encoding='utf-8'))
    lista = [m.strip() for m in args.motores.split(',') if m.strip()]
    for m in lista:
        if m not in motores.MOTORES:
            sys.exit(f'motor desconhecido: {m}. Opções: {", ".join(motores.MOTORES)}')
    saida = Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)
    cfg = Config(antecipar=not args.sem_antecipar)
    resultados = []
    for n, tr in enumerate(trechos, 1):
        print(f'\n[{n}/{len(trechos)}] {tr.titulo} ({rt.fmt(tr.inicio)}–{rt.fmt(tr.fim)}, {len(tr.slides)} slides)')
        audio = motores.carregar_audio(args.arquivo, tr.inicio, tr.fim)
        wav = f'trecho-{n}.wav'
        motores.salvar_wav(audio, saida / wav)
        texto = '\n'.join(s.texto for s in tr.slides)
        r = {'trecho': tr, 'wav': wav, 'motores': []}
        for m in lista:
            t = time.perf_counter()
            leituras, proc = motores.rodar(m, audio, tr.titulo, texto, vocabulario(tr))
            trocas = seguir(tr.slides, leituras, cfg)
            nt = notas(tr, trocas)
            amostra, ultimo = [], -99.0
            for tl, x in leituras:
                if tl - ultimo >= 5 and x:
                    amostra.append((tl, x))
                    ultimo = tl
            r['motores'].append({'motor': m, 'descricao': motores.MOTORES[m], 'trocas': trocas,
                                 'notas': nt, 'processamento': proc, 'amostra': amostra})
            resumo = f'{nt["trocas"]} trocas, {nt["slides_vistos"]} slides vistos'
            if tr.marcas:
                resumo = (f'{nt["tempo_certo"]}% do tempo com o slide certo, {nt["trocas_certas"]} trocas certas, '
                          f'{nt["erradas"]} erradas, atraso médio {nt["atraso_medio"]}s')
            print(f'  {m:<24} {resumo}  [{proc:.0f}s de processamento, {time.perf_counter() - t:.0f}s no total]')
        resultados.append(r)
    rel = html_relatorio(args.arquivo, resultados, saida)
    json_resultados(resultados, saida)
    print(f'\nRelatório: {rel.resolve()}')


def main(argv=None):
    p = argparse.ArgumentParser(description='Fase 0 do Operador (LouvorFlow): reconhecimento de voz x slides')
    sub = p.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('slides', help='mostra os slides numerados do roteiro')
    s.add_argument('roteiro')
    s.set_defaults(func=cmd_slides)
    t = sub.add_parser('testar', help='roda os motores e gera o relatório')
    t.add_argument('arquivo', help='vídeo ou áudio da live (mp4, mkv, mp3, wav...)')
    t.add_argument('roteiro')
    t.add_argument('--motores', default='vosk,vosk-letra,whisper-small',
                   help='lista separada por vírgula: vosk, vosk-letra, vosk-grande, whisper-base, whisper-small, '
                        'whisper-medium, whisper-turbo, whisper-small-sem-dica')
    t.add_argument('--saida', default='resultado')
    t.add_argument('--sem-antecipar', action='store_true', help='só troca quando o cantor começa o slide seguinte')
    t.set_defaults(func=cmd_testar)
    args = p.parse_args(argv)
    try:
        args.func(args)
    except (ValueError, FileNotFoundError) as e:
        sys.exit(f'Erro: {e}')


if __name__ == '__main__':
    main()
