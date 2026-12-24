"""BGM と効果音を作る。曲も効果音も自作で、既存の曲や録音は使っていない。
演奏の音色だけ FluidR3 GM（MIT ライセンス）を使う。
使い方: apt install fluidsynth fluid-soundfont-gm ffmpeg && python3 tools/make-audio.py
"""
import random
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'public' / 'audio'
SF2 = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
SR = 44100
BPM = 66
TPQ = 480
rnd = random.Random(8)

# ---------------- BGM ----------------
# (コード, 拍数, 左手の和音, ベースの根音と5度)
FM, D7, GM, C7, AM = 'FM', 'D7', 'GM', 'C7', 'AM'
VOICE = {
    'FM': [52, 55, 57, 60], 'F6': [50, 55, 57, 60], 'D7': [54, 57, 60, 63], 'GM': [53, 57, 58, 62],
    'C7': [52, 57, 58, 62], 'AM': [52, 55, 60, 62], 'BbM': [50, 57, 60, 62], 'Bbm': [49, 56, 60, 61],
    'Eb7': [49, 55, 58, 65], 'Bh': [50, 53, 57, 60], 'E7': [50, 56, 59, 65],
}
BASS = {
    'FM': (41, 48), 'F6': (41, 48), 'D7': (38, 45), 'GM': (43, 38), 'C7': (36, 43), 'AM': (45, 40),
    'BbM': (46, 41), 'Bbm': (46, 41), 'Eb7': (39, 46), 'Bh': (47, 41), 'E7': (40, 47),
}
A = [[(FM, 4)], [(D7, 4)], [(GM, 4)], [(C7, 4)], [(AM, 4)], [(D7, 4)], [(GM, 2), (C7, 2)], [('F6', 2), (C7, 2)]]
B = [[('BbM', 4)], [('Bbm', 2), ('Eb7', 2)], [(AM, 4)], [(D7, 4)], [(GM, 4)], [('Bh', 2), ('E7', 2)],
     [(AM, 2), (D7, 2)], [(GM, 2), (C7, 2)]]
# 旋律：(小節内の拍, 音, 長さ)
MA = [
    [(1, 72, .6), (1.66, 74, .3), (2, 76, 1.5), (3.66, 72, .3)],
    [(0, 69, 1), (1, 72, .6), (1.66, 75, .3), (2, 74, 1.9)],
    [(1, 70, .6), (1.66, 74, .3), (2, 77, 1.4), (3.66, 81, .3)],
    [(0, 79, 1.5), (1.66, 76, .3), (2, 74, .6), (2.66, 69, 1.2)],
    [(1, 72, .6), (1.66, 76, .3), (2, 79, 1.5), (3.66, 76, .3)],
    [(0, 78, 1), (1, 75, .6), (1.66, 72, .3), (2, 69, 1.5)],
    [(0, 70, .6), (.66, 69, .3), (1, 67, .6), (1.66, 70, .3), (2, 76, 1), (3, 74, .9)],
    [(0, 72, 2.6)],
]
MA2 = [
    [(0, 84, 1.4), (1.66, 81, .3), (2, 79, .6), (2.66, 76, 1.2)],
    [(1, 75, .3), (1.33, 78, .3), (1.66, 81, .3), (2, 84, 1.8)],
    [(0, 82, .6), (.66, 81, .3), (1, 77, .9), (2.66, 74, .3), (3, 70, .8)],
    [(0, 76, 1.6), (2, 74, .3), (2.33, 72, .3), (2.66, 70, .3), (3, 69, .9)],
    [(1, 67, .6), (1.66, 72, .3), (2, 76, 1.9)],
    [(0, 75, .9), (1, 74, .6), (1.66, 72, .3), (2, 66, 1.6)],
    [(1, 70, .6), (1.66, 74, .3), (2, 81, 1), (3, 79, .8)],
    [(0, 77, 2.8)],
]
MB = [
    [(0, 74, 1.6), (1.66, 77, .3), (2, 81, 1.9)],
    [(0, 80, 1), (1, 77, .6), (1.66, 73, .3), (2, 70, 1.6)],
    [(1, 72, .6), (1.66, 76, .3), (2, 79, 1.9)],
    [(0, 78, .6), (.66, 75, .3), (1, 74, .6), (1.66, 72, .3), (2, 69, 1.8)],
    [(1, 70, .6), (1.66, 74, .3), (2, 77, 1.5), (3.66, 74, .3)],
    [(0, 74, 1.6), (1.66, 77, .3), (2, 76, 1), (3, 68, .9)],
    [(0, 72, 1.6), (1.66, 76, .3), (2, 75, 1), (3, 72, .9)],
    [(0, 70, 1.6), (2, 69, .9), (3, 70, .9)],
]


def compose():
    notes = []  # (ch, 開始拍, 音, 長さ, 強さ)
    form = [(None, A[4:]), (MA, A), (MA2, A), (MB, B), (MA, A)]
    bar = 0

    def add(ch, beat, note, dur, vel, loose=.012):
        notes.append((ch, max(0, beat + rnd.gauss(.01, loose)), note, dur, max(8, min(115, int(vel + rnd.gauss(0, 3))))))

    for si, (mel, chords) in enumerate(form):
        for i, line in enumerate(chords):
            t = bar * 4
            beat = 0
            for name, length in line:
                # 左手：裏拍を交えた静かな合いの手
                hits = [(0.0, 1.7)] if length == 2 else rnd.choice([[(0, 2.4), (2.66, 1.0)], [(0, 1.4), (1.66, 2.1)], [(0.66, 3.0)], [(0, 3.4)]])
                for h, d in hits:
                    for k, n in enumerate(VOICE[name]):
                        add(0, t + beat + h + k * .012, n, d, 37 if h else 41)
                root, fifth = BASS[name]
                if mel is MB:  # 中間部だけ歩くベース
                    path = [root, root + 4 if name in ('BbM', D7, C7, 'Eb7', 'E7') else root + 3, fifth, root + 1][:length]
                    for k, n in enumerate(path):
                        add(1, t + beat + k, n, .92, 62)
                else:
                    add(1, t + beat, root, 1.75, 66)
                    if length == 4:
                        add(1, t + 2, fifth, 1.5, 58)
                        if rnd.random() < .5:
                            add(1, t + 3.66, root - 1 if root > 37 else root + 2, .3, 46)
                beat += length
            if mel:
                for b, n, d in mel[i]:
                    add(0, t + b + .03, n, d, 58 + 8 * (n > 78) + (5 if b == int(b) else 0), .02)
                    if d > 1.4 and rnd.random() < .35:
                        add(0, t + b + .03, n - 12, d, 34)
            # ブラシ：擦る音とハイハットの踏み
            if si or i >= 2:
                for q in range(4):
                    add(9, t + q, 51, .5, 30 if q % 2 == 0 else 36)
                    if q % 2:
                        add(9, t + q + .66, 51, .3, 23)
                        add(9, t + q, 44, .2, 38)
                    add(9, t + q + (.0 if q % 2 else .02), 40 if q % 2 else 38, .5, 25)
            bar += 1
    t = bar * 4
    for k, n in enumerate([41, 53, 57, 60, 64, 67, 72, 79]):
        add(1 if k == 0 else 0, t + k * .07, n, 5, 62 if k == 0 else 45)
    add(9, t, 51, 3, 34)
    return notes, (t + 7) * 60 / BPM


def midi(notes):
    def vlq(n):
        b = [n & 127]
        while n > 127:
            n >>= 7
            b.insert(0, (n & 127) | 128)
        return bytes(b)
    ev = [(0, 0, bytes([0xC0, 0])), (0, 0, bytes([0xC1, 32])), (0, 0, bytes([0xC9, 40]))]
    for ch, pan, vol, rev in [(0, 58, 100, 62), (1, 70, 104, 30), (9, 76, 78, 55)]:
        ev += [(0, 0, bytes([0xB0 | ch, c, v])) for c, v in [(10, pan), (7, vol), (91, rev)]]
    for ch, beat, n, d, v in notes:
        s, e = int(beat * TPQ), int((beat + d) * TPQ)
        ev += [(s, 2, bytes([0x90 | ch, n, v])), (e, 1, bytes([0x80 | ch, n, 0]))]
    ev.sort(key=lambda x: (x[0], x[1]))
    data, now = vlq(0) + b'\xff\x51\x03' + int(60e6 / BPM).to_bytes(3, 'big'), 0
    for t, _, b in ev:
        data += vlq(t - now) + b
        now = t
    data += vlq(TPQ * 6) + b'\xff\x2f\x00'
    return b'MThd' + struct.pack('>IHHH', 6, 0, 1, TPQ) + b'MTrk' + struct.pack('>I', len(data)) + data


def make_bgm():
    notes, seconds = compose()
    with tempfile.TemporaryDirectory() as d:
        mid, wav = f'{d}/a.mid', f'{d}/a.wav'
        Path(mid).write_bytes(midi(notes))
        subprocess.run(['fluidsynth', '-ni', '-g', '0.7', '-r', str(SR), '-o', 'synth.reverb.room-size=0.62',
                        '-o', 'synth.reverb.damp=0.5', '-o', 'synth.reverb.width=0.9', '-o', 'synth.reverb.level=0.55',
                        '-F', wav, SF2, mid], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        # 小さなスピーカーで隣の部屋から聞こえるような、丸い音にする
        fx = (f'atrim=0:{seconds:.2f},highpass=f=45,lowpass=f=7200,equalizer=f=320:t=q:w=1:g=1.5,'
              f'loudnorm=I=-20:TP=-3:LRA=9,afade=t=out:st={seconds - 4:.2f}:d=4')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af', fx, '-ar', str(SR), '-ac', '2',
                        '-b:a', '112k', str(OUT / 'bgm.mp3')], check=True)


# ---------------- 効果音 ----------------
def t_axis(sec):
    return np.arange(int(SR * sec)) / SR


def modes(sec, parts):
    t = t_axis(sec)
    return sum(a * np.sin(2 * np.pi * f * t + p) * np.exp(-t / d) for f, a, d, p in parts)


def noise(sec, lo, hi, seed):
    n = int(SR * sec)
    s = np.fft.rfft(np.random.default_rng(seed).standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    s *= np.exp(-((np.log2(np.maximum(f, 1)) - np.log2((lo * hi) ** .5)) / (np.log2(hi / lo) / 2)) ** 2)
    x = np.fft.irfft(s, n)
    return x / np.abs(x).max()


def save(name, x, peak):
    x = x / np.abs(x).max() * peak
    n = min(len(x) // 4, 400)
    x[-n:] *= np.linspace(1, 0, n)
    with wave.open(str(OUT / f'{name}.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype('<i2').tobytes())


def make_sfx():
    t = t_axis(.28)
    # 石がフェルト越しに盤へ当たる「カチッ」：硬い打撃＋木の胴鳴り
    hit = noise(.28, 1800, 7000, 1) * np.exp(-t / .0028) * .9
    body = modes(.28, [(2350, .50, .013, 0), (3720, .34, .009, 1), (5480, .16, .006, 2), (1180, .30, .018, .5),
                       (412, .42, .030, 0), (188, .55, .045, 0)])
    save('place', hit + body, .82)
    t = t_axis(.18)
    save('flip', noise(.18, 2200, 7500, 2) * np.exp(-t / .002) * .7
         + modes(.18, [(2780, .5, .010, 0), (4310, .3, .007, 1), (1390, .3, .013, 0), (430, .3, .020, 0)]), .6)
    t = t_axis(.26)
    save('lift', noise(.26, 900, 4200, 3) * np.sin(np.pi * np.minimum(1, t / .26)) ** 2 * .5
         + noise(.26, 3000, 8000, 4) * np.exp(-t / .004) * .5, .16)
    t = t_axis(.12)
    save('count', modes(.12, [(3100, .5, .008, 0), (1550, .4, .011, 0), (520, .3, .016, 0)])
         + noise(.12, 2500, 8000, 5) * np.exp(-t / .0015) * .4, .42)
    save('button', modes(.10, [(1250, .5, .010, 0), (2500, .2, .006, 0), (330, .4, .014, 0)]), .28)
    # 決着：柔らかな鉄琴風の和音
    chord = np.zeros(int(SR * 3.2))
    for i, f in enumerate([349.23, 440.0, 523.25, 659.26, 783.99]):
        s = int(SR * .085 * i)
        v = modes(3.2, [(f, 1, 1.1, 0), (f * 3.98, .16, .22, 0), (f * 9.2, .05, .05, 0)])
        chord[s:] += v[:len(chord) - s] * (.8 - .08 * i)
    save('result', chord * np.minimum(1, np.arange(len(chord)) / 60), .5)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    make_sfx()
    make_bgm()
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size // 1024, 'KB')
