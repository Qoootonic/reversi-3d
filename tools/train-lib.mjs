import fs from 'node:fs';

export async function loadEngine(weightsFile) {
  const { instance } = await WebAssembly.instantiate(
    fs.readFileSync(new URL('../engine/engine.wasm', import.meta.url)), { env: { now: () => performance.now() } });
  const e = instance.exports;
  e.init();
  const table = e.tableSize();
  const n = table * e.stages();
  const w = () => new Int8Array(e.memory.buffer, e.weightsPtr(), n);
  if (weightsFile) w().set(new Int8Array(fs.readFileSync(weightsFile)));
  else {
    // 学習の出発点にする、手書きの素朴な評価（着手可能数と隅まわりだけ）
    const v = w();
    const corner = 59049;
    const mp = table - 80;
    for (let s = 0; s < e.stages(); s++) {
      for (let i = 0; i < 19683; i++) {
        const c = i % 3;
        const x = Math.floor(i / 81) % 3;
        v[s * table + corner + i] = c === 1 ? 45 : c === 2 ? -45 : x === 1 ? -14 : x === 2 ? 14 : 0;
      }
      for (let i = 0; i < 40; i++) { v[s * table + mp + i] = i * 3; v[s * table + mp + 40 + i] = -i * 3; }
    }
  }
  e.clear();
  return { e, table, n, w };
}
export const START_P = (1n << 28n) | (1n << 35n);
export const START_O = (1n << 27n) | (1n << 36n);
export const U = (x) => BigInt.asUintN(64, x);
export const pop = (x) => { let n = 0; for (x = U(x); x; x &= x - 1n) n++; return n; };
export const bits = (x) => { const r = []; x = U(x); for (let i = 0; x; i++, x >>= 1n) if (x & 1n) r.push(i); return r; };

export function step(e, P, O, s) {
  const f = U(e.flipMask(P, O, s));
  return [U(O & ~f), U(P | f | (1n << BigInt(s)))];
}

/** 浅い読みで手を選ぶ。残り endgame 個以下は読み切る */
export function choose(e, P, O, moves, depth, endgame) {
  const empties = 64 - pop(P | O);
  let best = -1e9;
  let move = moves[0];
  if (empties <= endgame) {
    let a = -65;
    for (const s of moves) {
      const [p, o] = step(e, P, O, s);
      const v = -e.searchEnd(p, o, -65, -a);
      if (v > best) { best = v; move = s; a = Math.max(a, v); }
    }
    return [move, best];
  }
  for (const s of moves) {
    const [p, o] = step(e, P, O, s);
    const v = -e.searchMid(p, o, depth - 1, -30000, -best);
    if (v > best) { best = v; move = s; }
  }
  return [move, best / 8];
}
