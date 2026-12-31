"""Leitura do áudio e os motores de reconhecimento, simulando o culto ao vivo.

Cada motor devolve uma lista de leituras (momento, texto ouvido recentemente). O momento já
inclui o tempo que o computador levou para processar: se o modelo for lento, as leituras
chegam atrasadas, como aconteceria no culto.
"""
from __future__ import annotations

import json
import os
import sys
import time
import types
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

TAXA = 16000
CACHE = Path(os.environ.get('FASE0_CACHE', Path.home() / '.cache' / 'louvorflow-fase0'))

VOSK_MODELOS = {
    'pequeno': 'vosk-model-small-pt-0.3',           # ~31 MB
    'grande': 'vosk-model-pt-fb-v0.1.1-20220516_2113',  # ~1,6 GB
}

# Nomes aceitos em --motores
MOTORES = {
    'vosk': 'Vosk pequeno, vocabulário livre',
    'vosk-letra': 'Vosk pequeno, só as palavras da letra',
    'vosk-grande': 'Vosk grande (1,6 GB), vocabulário livre',
    'whisper-base': 'Whisper base com a letra como dica',
    'whisper-small': 'Whisper small com a letra como dica',
    'whisper-medium': 'Whisper medium com a letra como dica',
    'whisper-turbo': 'Whisper large-v3-turbo com a letra como dica',
    'whisper-base-sem-dica': 'Whisper base sem dica',
    'whisper-small-sem-dica': 'Whisper small sem dica (mostra se a dica inventa palavras)',
}
PADRAO = ['vosk', 'vosk-letra', 'whisper-small']


def carregar_audio(arquivo: str, inicio: float, fim: float) -> np.ndarray:
    """Decodifica só o trecho [inicio, fim] do vídeo/áudio, em 16 kHz mono float32."""
    import av

    with av.open(arquivo) as c:
        s = c.streams.audio[0]
        c.seek(int(max(0.0, inicio - 1) * av.time_base))
        rs = av.AudioResampler(format='s16', layout='mono', rate=TAXA)
        partes, t0 = [], None
        for frame in c.decode(s):
            if frame.time is None:
                continue
            if frame.time > fim + 0.5:
                break
            for f in rs.resample(frame):
                if t0 is None:
                    t0 = frame.time
                partes.append(f.to_ndarray().reshape(-1))
        if t0 is None:
            raise ValueError(f'não achei áudio entre {inicio}s e {fim}s em {arquivo}')
    audio = np.concatenate(partes).astype(np.float32) / 32768.0
    ini = int(round((inicio - t0) * TAXA))
    audio = audio[max(0, ini): max(0, ini) + int(round((fim - inicio) * TAXA))]
    if ini < 0:
        audio = np.concatenate([np.zeros(-ini, np.float32), audio])
    return audio


def salvar_wav(audio: np.ndarray, caminho: Path) -> None:
    import wave

    with wave.open(str(caminho), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TAXA)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes())


# ---------------------------------------------------------------- Vosk

def _importar_vosk():
    # O vosk importa `srt` só para legendas; em alguns Pythons esse pacote não instala.
    if 'srt' not in sys.modules:
        try:
            import srt  # noqa: F401
        except ImportError:
            sys.modules['srt'] = types.ModuleType('srt')
    import vosk

    vosk.SetLogLevel(-1)
    return vosk


def _modelo_vosk(nome: str) -> str:
    pasta = CACHE / nome
    if not pasta.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        url = f'https://alphacephei.com/vosk/models/{nome}.zip'
        zipado = CACHE / f'{nome}.zip'
        print(f'  baixando {url} (só na primeira vez)...', flush=True)
        urllib.request.urlretrieve(url, zipado)
        with zipfile.ZipFile(zipado) as z:
            z.extractall(CACHE)
        zipado.unlink()
    return str(pasta)


def vosk_leituras(audio: np.ndarray, modelo: str, vocabulario: list[str] | None, bloco: float = 0.25):
    vosk = _importar_vosk()
    m = vosk.Model(_modelo_vosk(VOSK_MODELOS[modelo]))
    if vocabulario:
        rec = vosk.KaldiRecognizer(m, TAXA, json.dumps(sorted(set(vocabulario)) + ['[unk]'], ensure_ascii=False))
    else:
        rec = vosk.KaldiRecognizer(m, TAXA)
    pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes()
    passo = int(bloco * TAXA) * 2
    historico: list[str] = []
    leituras, relogio, processamento = [], 0.0, 0.0
    for k in range(0, len(pcm), passo):
        fim_bloco = (k + passo) / 2 / TAXA
        t = time.perf_counter()
        if rec.AcceptWaveform(pcm[k:k + passo]):
            historico += json.loads(rec.Result()).get('text', '').split()
            parcial = []
        else:
            parcial = json.loads(rec.PartialResult()).get('partial', '').split()
        gasto = time.perf_counter() - t
        processamento += gasto
        relogio = max(relogio, fim_bloco) + gasto
        historico = historico[-40:]
        texto = ' '.join([w for w in historico + parcial if w != '[unk]'][-20:])
        leituras.append((relogio, texto))
    historico += json.loads(rec.FinalResult()).get('text', '').split()
    return leituras, processamento


# ---------------------------------------------------------------- Whisper

_whisper_cache: dict = {}


def whisper_leituras(audio: np.ndarray, tamanho: str, dica: str | None, passo: float = 2.0, janela: float = 6.0):
    from faster_whisper import WhisperModel

    if tamanho not in _whisper_cache:
        print(f'  carregando Whisper {tamanho} (baixa na primeira vez)...', flush=True)
        _whisper_cache[tamanho] = WhisperModel(tamanho, device='cpu', compute_type='int8')
    modelo = _whisper_cache[tamanho]
    dur = len(audio) / TAXA
    leituras, relogio, processamento = [], 0.0, 0.0
    fim_janela = min(passo, dur)
    while True:
        a = audio[int(max(0.0, fim_janela - janela) * TAXA): int(fim_janela * TAXA)]
        t = time.perf_counter()
        segs, _ = modelo.transcribe(
            a, language='pt', beam_size=1, initial_prompt=dica, condition_on_previous_text=False,
            without_timestamps=True, vad_filter=False, no_speech_threshold=0.6,
            # Sem as novas tentativas com temperatura e com limite de texto: ao vivo, uma
            # leitura que "enrosca" repetindo frases atrasaria tudo por dezenas de segundos.
            temperature=0.0, max_new_tokens=64,
        )
        texto = ' '.join(s.text.strip() for s in segs if s.no_speech_prob < 0.6)
        gasto = time.perf_counter() - t
        processamento += gasto
        relogio = max(relogio, fim_janela) + gasto
        leituras.append((relogio, texto))
        if fim_janela >= dur:
            break
        # Ao vivo, a próxima leitura usa o áudio mais recente disponível.
        fim_janela = min(dur, max(fim_janela + passo, relogio))
    return leituras, processamento


def rodar(motor: str, audio: np.ndarray, titulo: str, texto_slides: str, vocabulario: list[str]):
    """Devolve (leituras, segundos de processamento)."""
    if motor == 'vosk':
        return vosk_leituras(audio, 'pequeno', None)
    if motor == 'vosk-letra':
        return vosk_leituras(audio, 'pequeno', vocabulario)
    if motor == 'vosk-grande':
        return vosk_leituras(audio, 'grande', None)
    if motor.startswith('whisper-'):
        nome = motor.removeprefix('whisper-')
        sem_dica = nome.endswith('-sem-dica')
        nome = nome.removesuffix('-sem-dica')
        tamanho = {'turbo': 'large-v3-turbo'}.get(nome, nome)
        dica = None if sem_dica else (titulo + '. ' + texto_slides.replace('\n', ' '))[:600]
        return whisper_leituras(audio, tamanho, dica)
    raise ValueError(f'motor desconhecido: {motor}. Opções: {", ".join(MOTORES)}')
