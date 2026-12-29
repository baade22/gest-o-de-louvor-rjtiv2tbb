"""Notas de cada motor e o relatório em HTML."""
from __future__ import annotations

import html
import json
from pathlib import Path

from roteiro import Trecho, fmt
from seguidor import Troca

ANTES, DEPOIS = 3.0, 6.0  # janela para considerar uma troca "certa" em relação à marca


def linha_do_tempo(trocas: list[Troca], dur: float, inicial: int = 1) -> list[tuple[float, float, int]]:
    blocos, t, s = [], 0.0, inicial
    for tr in trocas:
        if tr.slide == s:
            continue
        if tr.t > t:
            blocos.append((t, min(tr.t, dur), s))
        t, s = tr.t, tr.slide
    if t < dur:
        blocos.append((t, dur, s))
    return blocos


def notas(trecho: Trecho, trocas: list[Troca]) -> dict:
    dur = trecho.duracao
    visitados = {1} | {t.slide for t in trocas}
    voltas = sum(1 for a, b in zip([1] + [t.slide for t in trocas], [t.slide for t in trocas]) if b < a)
    r = {
        'trocas': len(trocas),
        'voltas': voltas,
        'slides_vistos': f'{len(visitados)}/{len(trecho.slides)}',
    }
    if not trecho.marcas:
        return r
    verdade = [(t - trecho.inicio, s) for t, s in trecho.marcas]
    t0 = max(0.0, verdade[0][0])
    nossa = linha_do_tempo(trocas, dur)
    certa = linha_do_tempo([Troca(t, s, '', '', 0) for t, s in verdade], dur, verdade[0][1])
    # tempo com o slide certo na tela, a partir da primeira marca
    acerto = 0.0
    for a0, a1, sa in nossa:
        for b0, b1, sb in certa:
            lo, hi = max(a0, b0, t0), min(a1, b1)
            if hi > lo and sa == sb:
                acerto += hi - lo
    usadas, atrasos = set(), []
    for tv, sv in verdade[1:]:
        for k, tr in enumerate(trocas):
            if k not in usadas and tr.slide == sv and tv - ANTES <= tr.t <= tv + DEPOIS:
                usadas.add(k)
                atrasos.append(tr.t - tv)
                break
    esperadas = max(1, len(verdade) - 1)
    r.update({
        'tempo_certo': round(100 * acerto / max(1e-9, dur - t0)),
        'trocas_certas': f'{len(atrasos)}/{len(verdade) - 1}',
        'perdidas': len(verdade) - 1 - len(atrasos),
        'erradas': len([k for k, tr in enumerate(trocas) if k not in usadas and tr.t >= t0 - ANTES]),
        'atraso_medio': round(sum(atrasos) / len(atrasos), 1) if atrasos else None,
        '_pct_certas': round(100 * len(atrasos) / esperadas),
    })
    return r


CORES = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#dc2626', '#0891b2', '#65a30d', '#c026d3', '#ea580c', '#4f46e5']


def _barra(blocos, dur, slides_refrao):
    partes = []
    for a, b, s in blocos:
        w = 100 * (b - a) / dur
        cor = CORES[(s - 1) % len(CORES)]
        partes.append(
            f'<div class="b" style="left:{100 * a / dur:.3f}%;width:{w:.3f}%;background:{cor}" '
            f'title="slide {s} de {fmt(a)} a {fmt(b)}">{s if w > 2 else ""}</div>'
        )
    return '<div class="barra">' + ''.join(partes) + '</div>'


def html_relatorio(arquivo: str, resultados: list[dict], saida: Path) -> Path:
    css = """
    body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:1100px;margin:24px auto;padding:0 16px;color:#0f172a}
    h1{font-size:22px} h2{margin-top:36px;border-top:1px solid #e2e8f0;padding-top:18px}
    table{border-collapse:collapse;width:100%;margin:10px 0;font-size:14px}
    td,th{border:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}
    th{background:#f1f5f9} .slides{columns:2;font-size:13px;color:#334155}
    .slides div{break-inside:avoid;margin-bottom:6px} .num{font-weight:700;color:#1e3a8a}
    .barra{position:relative;height:22px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;margin:2px 0 8px}
    .b{position:absolute;top:0;bottom:0;color:#fff;font-size:11px;text-align:center;line-height:22px;overflow:hidden;border-right:1px solid #fff}
    a.t{cursor:pointer;color:#1d4ed8;text-decoration:underline} details{margin:6px 0 14px}
    .ok{color:#15803d;font-weight:600} .ruim{color:#b91c1c;font-weight:600} small{color:#64748b}
    audio{width:100%;position:sticky;top:0;background:#fff;z-index:2}
    """
    p = [f'<!doctype html><meta charset="utf-8"><title>Fase 0 – reconhecimento</title><style>{css}</style>',
         f'<h1>Fase 0: reconhecimento de voz para trocar slides</h1><p><small>Arquivo: {html.escape(arquivo)}</small></p>',
         '<p>Cada barra mostra qual slide estaria na tela ao longo do trecho. Clique num horário para ouvir aquele momento.</p>']
    for n, r in enumerate(resultados, 1):
        tr: Trecho = r['trecho']
        dur = tr.duracao
        p.append(f'<h2>{n}. {html.escape(tr.titulo)} <small>({"leitura" if tr.tipo == "leitura" else "música"}, '
                 f'{fmt(tr.inicio)}–{fmt(tr.fim)})</small></h2>')
        p.append(f'<audio id="a{n}" controls preload="none" src="{html.escape(r["wav"])}"></audio>')
        cab = ['Motor', 'Trocas', 'Voltas', 'Slides vistos', 'Processamento']
        if tr.marcas:
            cab[1:1] = ['Tempo com slide certo', 'Trocas certas', 'Erradas', 'Atraso médio']
        p.append('<table><tr>' + ''.join(f'<th>{c}</th>' for c in cab) + '</tr>')
        for m in r['motores']:
            nt = m['notas']
            vel = f'{m["processamento"]:.0f}s para {dur:.0f}s de áudio ({m["processamento"] / dur:.2f}x)'
            cel = [html.escape(m['descricao']), nt['trocas'], nt['voltas'], nt['slides_vistos'], vel]
            if tr.marcas:
                cls = 'ok' if nt['tempo_certo'] >= 80 else 'ruim' if nt['tempo_certo'] < 50 else ''
                atraso = '–' if nt['atraso_medio'] is None else f'{nt["atraso_medio"]:+.1f}s'
                cel[1:1] = [f'<span class="{cls}">{nt["tempo_certo"]}%</span>', nt['trocas_certas'], nt['erradas'], atraso]
            p.append('<tr>' + ''.join(f'<td>{c}</td>' for c in cel) + '</tr>')
        p.append('</table>')
        refr = {s.numero for s in tr.slides if s.refrao}
        if tr.marcas:
            verdade = [Troca(t - tr.inicio, s, '', '', 0) for t, s in tr.marcas]
            p.append('<b>Referência (marcas do roteiro)</b>' + _barra(linha_do_tempo(verdade, dur, tr.marcas[0][1]), dur, refr))
        for m in r['motores']:
            p.append(f'<b>{html.escape(m["descricao"])}</b>' + _barra(linha_do_tempo(m['trocas'], dur), dur, refr))
        for m in r['motores']:
            linhas = ''.join(
                f'<tr><td><a class="t" onclick="ir({n},{t.t:.2f})">{fmt(tr.inicio + t.t)}</a></td><td>{t.slide}</td>'
                f'<td>{t.motivo}</td><td>{html.escape(t.ouvido)}</td></tr>'
                for t in m['trocas'])
            ouvido = ''.join(
                f'<div><a class="t" onclick="ir({n},{t:.2f})">{fmt(tr.inicio + t)}</a> {html.escape(x)}</div>'
                for t, x in m['amostra'])
            p.append(f'<details><summary>Trocas de <b>{html.escape(m["descricao"])}</b> ({len(m["trocas"])})</summary>'
                     f'<table><tr><th>Quando</th><th>Slide</th><th>Por quê</th><th>O que tinha ouvido</th></tr>{linhas}</table>'
                     f'<details><summary>O que o motor ouviu (a cada ~5 s)</summary><small>{ouvido}</small></details></details>')
        p.append('<details><summary>Slides</summary><div class="slides">' + ''.join(
            f'<div><span class="num">{s.numero}</span> <small>{html.escape(s.secao)}</small><br>'
            f'{html.escape(s.texto).replace(chr(10), "<br>")}</div>' for s in tr.slides) + '</div></details>')
    p.append('<script>function ir(n,t){const a=document.getElementById("a"+n);a.currentTime=Math.max(0,t-2);a.play()}</script>')
    caminho = saida / 'relatorio.html'
    caminho.write_text('\n'.join(p), encoding='utf-8')
    return caminho


def json_resultados(resultados: list[dict], saida: Path) -> Path:
    dados = []
    for r in resultados:
        tr = r['trecho']
        dados.append({
            'titulo': tr.titulo, 'tipo': tr.tipo, 'inicio': tr.inicio, 'fim': tr.fim,
            'motores': [{
                'motor': m['motor'], 'notas': m['notas'], 'processamento_s': round(m['processamento'], 1),
                'trocas': [t.__dict__ for t in m['trocas']],
            } for m in r['motores']],
        })
    caminho = saida / 'resultados.json'
    caminho.write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding='utf-8')
    return caminho
