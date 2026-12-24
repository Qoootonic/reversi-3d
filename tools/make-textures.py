"""木目・フェルトなどの質感画像を計算で作る（外部素材は使わない）。
使い方: pip install numpy scipy pillow && python3 tools/make-textures.py
"""
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

OUT = Path(__file__).resolve().parent.parent / 'public' / 'tex'
rng = np.random.default_rng(11)


def noise(h, w, sy, sx, seed):
    """大きさ sy,sx のなめらかな繰り返しノイズ（平均0・標準偏差1）"""
    n = np.random.default_rng(seed).standard_normal((h, w)).astype(np.float32)
    n = gaussian_filter1d(gaussian_filter1d(n, sy, axis=0, mode='wrap'), sx, axis=1, mode='wrap')
    return (n - n.mean()) / n.std()


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = [s[0] for s in stops]
    return np.stack([np.interp(t, xs, [s[1][c] for s in stops]) for c in range(3)], -1)


WALNUT = [(0.0, (34, 19, 12)), (0.22, (58, 34, 21)), (0.5, (94, 58, 36)),
          (0.78, (128, 82, 52)), (1.0, (158, 108, 70))]


def plank(h, w, seed, center, ring):
    """横方向に木目が走る一枚板。年輪の筒を斜めに切った断面として模様を出す"""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    v = y / h - center
    ph = 2 * np.pi * x / w
    r = np.random.default_rng(seed)
    depth = 0.17 + 0.10 * np.sin(ph + r.uniform(0, 6)) + 0.05 * np.sin(2 * ph + r.uniform(0, 6))
    drift = 0.05 * np.sin(ph + r.uniform(0, 6)) + 0.02 * np.sin(3 * ph + r.uniform(0, 6))
    v = v + drift + 0.012 * noise(h, w, h * .07, w * .05, seed + 1) + 0.0022 * noise(h, w, 5, w * .012, seed + 2)
    d = np.sqrt(v * v * 0.8 + depth * depth)
    rings = d * ring + 0.30 * noise(h, w, h * .10, w * .10, seed + 3)
    f = rings - np.floor(rings)
    # 早材から晩材へ緩やかに暗くなり、境目で急に明るく戻る
    line = np.where(f < .84, (f / .84) ** 2.3, 1 - (f - .84) / .16)
    line = gaussian_filter(line, (1.1, 3), mode='wrap')
    k = np.floor(rings).astype(int)
    amp = np.random.default_rng(seed + 9).uniform(.45, 1.0, 400)[np.clip(k, 0, 399)]
    fiber = noise(h, w, .8, 55, seed + 4) * .55 + noise(h, w, 2.2, 170, seed + 5) * .45
    broad = noise(h, w, h * .10, w * .22, seed + 6)
    tone = .66 - .43 * line * gaussian_filter(amp, 4) + .062 * fiber + .075 * broad
    # 導管：木目に沿った短く暗い筋
    p = np.random.default_rng(seed + 7).random((h, w)).astype(np.float32)
    pores = gaussian_filter1d((p > .9972).astype(np.float32), 7, axis=1, mode='wrap') * 17
    pores = np.clip(gaussian_filter1d(pores, .55, axis=0, mode='wrap'), 0, 1) * (.35 + .65 * line)
    tone = tone - .26 * pores
    # 光の向きで揺れる縞（ちぢみ杢）
    curl = noise(h, w, h * .16, 26, seed + 8)
    tone += .020 * curl
    height = np.clip(.72 - .5 * pores - .16 * line + .035 * fiber, 0, 1)
    return tone, height


def save(name, a, q=88):
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(OUT / name, quality=q, method=6)


def walnut_table():
    size, tones, heights = 2048, [], []
    rows = [430, 520, 372, 726 - 0]
    rows[-1] = size - sum(rows[:-1])
    for i, h in enumerate(rows):
        t, hh = plank(h, size, 100 + i * 37, [.35, .62, .1, .52][i], 30 * h / 500 + 9)
        t = np.roll(t, 700 * i, 1) + [.02, -.045, .03, -.015][i]
        edge = np.minimum(np.arange(h), np.arange(h)[::-1])[:, None]
        seam = np.exp(-(edge / 1.6) ** 2)
        tones.append(t - .30 * seam)
        heights.append(np.roll(hh, 700 * i, 1) - .5 * seam)
    t, h = np.concatenate(tones), np.concatenate(heights)
    save('walnut-table.webp', ramp(t, WALNUT))
    save('walnut-table-h.webp', h * 255, 82)


def walnut_frame():
    t, h = plank(512, 2048, 900, .3, 21)
    save('walnut-frame.webp', ramp(t * 1.02, WALNUT), 90)
    save('walnut-frame-h.webp', h * 255, 82)


def felt():
    """短い繊維を大量に重ねて、圧縮フェルトの毛羽立ちを作る"""
    n, count = 1024, 52000
    h = np.zeros((n, n), np.float32)
    p = rng.random((count, 2)) * n
    a = rng.random(count) * 2 * np.pi
    bend = rng.normal(0, .05, count)
    amp = rng.uniform(-.6, 1, count)
    for _ in range(26):
        ix = p.astype(int) % n
        np.add.at(h, (ix[:, 0], ix[:, 1]), amp)
        p += np.stack([np.sin(a), np.cos(a)], 1)
        a += bend
    h = gaussian_filter(h, .7, mode='wrap')
    h = (h - h.mean()) / h.std()
    h = h + .55 * noise(n, n, 9, 9, 5) + .3 * noise(n, n, 40, 40, 6)
    save('felt.webp', 128 + 38 * h, 86)


def ivory():
    n = 512
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n - .5
    r = np.hypot(x + .9, y * .8 + .1)
    lines = np.sin(r * 150 + 1.6 * noise(n, n, 60, 60, 3)) * .5 + .3 * np.sin(r * 61 + noise(n, n, 70, 70, 4))
    t = lines * .5 + .5 * noise(n, n, 50, 50, 7) + .12 * noise(n, n, 1.2, 14, 8)
    base = np.array([240, 230, 208], np.float32)
    save('ivory.webp', base + t[..., None] * np.array([3.0, 4.2, 7.0]), 92)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor() as ex:
        for f in [ex.submit(fn) for fn in (walnut_table, walnut_frame, felt, ivory)]:
            f.result()
    for f in sorted(OUT.iterdir()):
        print(f.name, f.stat().st_size // 1024, 'KB')
