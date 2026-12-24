/**
 * 評価の重みを自己対戦から学習する。
 * 使い方: node tools/train.mjs <繰り返し回数> <1回あたりの対局生成の秒数>
 * 結果は engine/weights.bin に保存される。その後 npm run build:engine で組み込む。
 */
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { START_O, START_P, U, bits, choose, loadEngine, pop, step } from './train-lib.mjs';

const LAMBDA = 0.6;
const OUT = new URL('../engine/weights.bin', import.meta.url);

if (!isMainThread) {
  const { seconds, weights, depth } = workerData;
  const { e } = await loadEngine(weights);
  const until = performance.now() + seconds * 1000;
  const P64 = [];
  const label = [];
  let games = 0;
  while (performance.now() < until) {
    e.resetClock(1e9);
    let P = START_P;
    let O = START_O;
    let side = 1;
    const randomPlies = 1 + Math.floor(Math.random() * Math.random() * 44);
    let pos = [];
    for (let ply = 0; ; ply++) {
      let m = bits(e.legal(P, O));
      if (!m.length) {
        [P, O] = [O, P];
        side = -side;
        m = bits(e.legal(P, O));
        if (!m.length) break;
      }
      let s;
      if (ply < randomPlies) {
        s = m[Math.floor(Math.random() * m.length)];
      } else {
        const empties = 64 - pop(P | O);
        const r = choose(e, P, O, m, depth, 12);
        s = r[0];
        pos.push([P, O, side, r[1] * side]);
        if (empties <= 12) {
          // 読み切った石差から逆にたどり、途中の読みの値を混ぜて正解にする（TD法）。
          // 結果だけを使うより、その後の悪手によるぶれが小さくなる
          let target = r[1] * side;
          for (let i = pos.length - 1; i >= 0; i--) {
            const [p, o, c, v] = pos[i];
            if (i < pos.length - 1) target = LAMBDA * target + (1 - LAMBDA) * v;
            P64.push(p, o);
            label.push(Math.round(target * c));
          }
          pos = null;
          break;
        }
      }
      [P, O] = step(e, P, O, s);
      side = -side;
    }
    games++;
    // 終盤の局面も学習に入れる
    if (!pos) {
      for (let i = 0; i < 4; i++) {
        const m = bits(e.legal(P, O));
        if (!m.length) break;
        const [s, v] = choose(e, P, O, m, 1, 13);
        if (i) { P64.push(P, O); label.push(v); }
        [P, O] = step(e, P, O, s);
      }
    }
  }
  const a = new BigUint64Array(P64);
  const b = Int8Array.from(label);
  parentPort.postMessage({ a, b, games }, [a.buffer, b.buffer]);
} else {
  const iterations = Number(process.argv[2] ?? 3);
  const seconds = Number(process.argv[3] ?? 60);
  let file = process.argv[4] ?? null;
  const threads = Math.max(1, Math.min(3, os.cpus().length - 1));
  let kept = [];
  for (let it = 0; it < iterations; it++) {
    const parts = await Promise.all(Array.from({ length: threads }, () => new Promise((ok, ng) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { seconds, weights: file, depth: it < iterations / 2 ? 3 : 4 } });
      w.once('message', ok);
      w.once('error', ng);
    })));
    kept = [...kept.slice(-(it < 3 ? 1 : 3) * threads), ...parts]; // 直近の数回分のデータで学習する
    if (process.env.DUMP) parts.forEach((q, i) => fs.writeFileSync(`${process.env.DUMP}/${it}-${i}.bin`, Buffer.concat([Buffer.from(q.a.buffer), Buffer.from(q.b.buffer)])));
    const { e, table, n } = await loadEngine();
    // 左右・斜めの鏡像で同じ意味になる番号をまとめる
    const canon = new Int32Array(table);
    const tie = (base, len, perm) => {
      const size = 3 ** len;
      for (let i = 0; i < size; i++) {
        let j = 0;
        for (let k = 0, x = i; k < len; k++, x = Math.floor(x / 3)) j += (x % 3) * 3 ** perm[k];
        canon[base + i] = base + Math.min(i, j);
      }
      return base + size;
    };
    let b = tie(0, 10, [7, 6, 5, 4, 3, 2, 1, 0, 9, 8]);
    b = tie(b, 9, [0, 3, 6, 1, 4, 7, 2, 5, 8]);
    for (const len of [8, 8, 8, 8, 7, 6, 5, 4]) b = tie(b, len, Array.from({ length: len }, (_, i) => len - 1 - i));
    for (let i = b; i < table; i++) canon[i] = i;

    const total = kept.reduce((s, p) => s + p.b.length, 0);
    const F = e.featuresPtr ? 40 : 0;
    const X = new Int32Array(total * F);
    const Y = new Float32Array(total);
    let k = 0;
    for (const p of kept) {
      for (let i = 0; i < p.b.length; i++) {
        const st = e.features(p.a[i * 2], p.a[i * 2 + 1]);
        const f = new Int32Array(e.memory.buffer, e.featuresPtr(), F);
        for (let j = 0; j < F; j++) X[k * F + j] = st * table + canon[f[j]];
        Y[k++] = p.b[i];
      }
    }
    const W = new Float32Array(n);
    const G = new Float32Array(n).fill(1);
    const order = Uint32Array.from({ length: total }, (_, i) => i);
    for (let i = total - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const val = Math.floor(total * 0.04);
    let msg = '';
    for (let ep = 0; ep < 14; ep++) {
      const lr = 0.32 * (1 - ep / 15);
      for (let q = val; q < total; q++) {
        const o = order[q] * F;
        let s = 0;
        for (let j = 0; j < F; j++) s += W[X[o + j]];
        const err = Math.max(-24, Math.min(24, Y[order[q]] - s));
        for (let j = 0; j < F; j++) {
          const i = X[o + j];
          const g = err / 8 - 0.004 * W[i];
          G[i] += g * g;
          W[i] += (lr * g) / Math.sqrt(G[i]);
        }
      }
      let se = 0;
      for (let q = 0; q < val; q++) {
        let s = 0;
        for (let j = 0; j < F; j++) s += W[X[order[q] * F + j]];
        se += (Y[order[q]] - s) ** 2;
      }
      msg = `rmse=${Math.sqrt(se / val).toFixed(2)}`;
    }
    const out = new Int8Array(n);
    for (let s = 0; s < n / table; s++) {
      for (let i = 0; i < table; i++) out[s * table + i] = Math.max(-127, Math.min(127, Math.round(W[s * table + canon[i]] * 8)));
    }
    fs.writeFileSync(OUT, out);
    file = OUT.pathname;
    console.log(`#${it + 1} games=${parts.reduce((s, p) => s + p.games, 0)} positions=${total} ${msg}`);
  }
}
