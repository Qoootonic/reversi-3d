// リバーシの探索エンジン（AssemblyScript → WebAssembly）。
// P = 手番側の石、O = 相手の石。ビット s が立っていればマス s に石がある（0 = a1）。
// 点数の単位は SCALE = 石1個。

@external("env", "now")
declare function now(): f64;

const SCALE: i32 = 8;
const INF: i32 = 30000;
const STAGES: i32 = 8;

// ---------- 盤の操作 ----------

const NOT_A: u64 = 0xfefefefefefefefe; // a列以外
const NOT_H: u64 = 0x7f7f7f7f7f7f7f7f;

@inline function ray(P: u64, m: u64, s: u64): u64 {
  // +s と -s の2方向を同時に調べる
  let a = m & (P << s); a |= m & (a << s); a |= m & (a << s); a |= m & (a << s); a |= m & (a << s); a |= m & (a << s);
  let b = m & (P >> s); b |= m & (b >> s); b |= m & (b >> s); b |= m & (b >> s); b |= m & (b >> s); b |= m & (b >> s);
  return (a << s) | (b >> s);
}

@inline function mobility(P: u64, O: u64): u64 {
  const inner = O & 0x7e7e7e7e7e7e7e7e;
  return (ray(P, inner, 1) | ray(P, O, 8) | ray(P, inner, 7) | ray(P, inner, 9)) & ~(P | O);
}

@inline function shiftDir(x: u64, d: i32): u64 {
  switch (d) {
    case 0: return (x << 1) & NOT_A;
    case 1: return (x >> 1) & NOT_H;
    case 2: return x << 8;
    case 3: return x >> 8;
    case 4: return (x << 9) & NOT_A;
    case 5: return (x >> 9) & NOT_H;
    case 6: return (x << 7) & NOT_H;
    default: return (x >> 7) & NOT_A;
  }
}

@inline function lineFlip(bit: u64, P: u64, O: u64, d: i32): u64 {
  let x = shiftDir(bit, d);
  let f: u64 = 0;
  while (x & O) { f |= x; x = shiftDir(x, d); }
  return x & P ? f : 0;
}

function flips(P: u64, O: u64, sq: i32): u64 {
  const b: u64 = (<u64>1) << (<u64>sq);
  return lineFlip(b, P, O, 0) | lineFlip(b, P, O, 1) | lineFlip(b, P, O, 2) | lineFlip(b, P, O, 3)
    | lineFlip(b, P, O, 4) | lineFlip(b, P, O, 5) | lineFlip(b, P, O, 6) | lineFlip(b, P, O, 7);
}

@inline function count(x: u64): i32 { return <i32>popcnt(x); }

@inline function flipV(x: u64): u64 { return bswap(x); }
@inline function flipH(x: u64): u64 {
  x = ((x >> 1) & 0x5555555555555555) | ((x & 0x5555555555555555) << 1);
  x = ((x >> 2) & 0x3333333333333333) | ((x & 0x3333333333333333) << 2);
  return ((x >> 4) & 0x0f0f0f0f0f0f0f0f) | ((x & 0x0f0f0f0f0f0f0f0f) << 4);
}
@inline function transpose(x: u64): u64 {
  let t = (x ^ (x >> 7)) & 0x00aa00aa00aa00aa; x ^= t ^ (t << 7);
  t = (x ^ (x >> 14)) & 0x0000cccc0000cccc; x ^= t ^ (t << 14);
  t = (x ^ (x >> 28)) & 0x00000000f0f0f0f0; return x ^ t ^ (t << 28);
}

// ---------- 評価（パターン） ----------
// 種類ごとの表の先頭。辺+2X(10) / 隅3x3(9) / 2・3・4列目(8) / 斜め8,7,6,5,4 / 着手可能数
const T_EDGE: i32 = 0;
const T_CORNER: i32 = T_EDGE + 59049;
const T_ROW2: i32 = T_CORNER + 19683;
const T_ROW3: i32 = T_ROW2 + 6561;
const T_ROW4: i32 = T_ROW3 + 6561;
const T_D8: i32 = T_ROW4 + 6561;
const T_D7: i32 = T_D8 + 6561;
const T_D6: i32 = T_D7 + 2187;
const T_D5: i32 = T_D6 + 729;
const T_D4: i32 = T_D5 + 243;
const T_MP: i32 = T_D4 + 81;
const T_MO: i32 = T_MP + 40;
const TABLE: i32 = T_MO + 40;
export const FEATURES: i32 = 40;

const weights = new StaticArray<i8>(TABLE * STAGES);
const pow3 = new StaticArray<i32>(1024);
const feat = new StaticArray<i32>(FEATURES);

export function tableSize(): i32 { return TABLE; }
export function stages(): i32 { return STAGES; }
export function weightsPtr(): usize { return changetype<usize>(weights); }
export function featuresPtr(): usize { return changetype<usize>(feat); }

export function init(): void {
  for (let i = 0; i < 1024; i++) {
    let v = 0, p = 1;
    for (let b = 0; b < 10; b++) { if (i & (1 << b)) v += p; p *= 3; }
    unchecked(pow3[i] = v);
  }
}

@inline function ix(p: u64, o: u64): i32 {
  return unchecked(pow3[<i32>p]) + 2 * unchecked(pow3[<i32>o]);
}
@inline function row(p: u64, o: u64, r: u64): i32 { return ix((p >> (r * 8)) & 255, (o >> (r * 8)) & 255); }
@inline function edge(p: u64, o: u64): i32 {
  return ix((p & 255) | ((p >> 1) & 256) | ((p >> 5) & 512), (o & 255) | ((o >> 1) & 256) | ((o >> 5) & 512));
}
@inline function c3(x: u64): u64 { return (x & 7) | ((x >> 5) & 0x38) | ((x >> 10) & 0x1c0); }
const COL: u64 = 0x0101010101010101;
@inline function dg(p: u64, o: u64, mask: u64, sh: u64): i32 {
  return ix(((p & mask) * COL) >> 56 >> sh, ((o & mask) * COL) >> 56 >> sh);
}

@inline function stageOf(P: u64, O: u64): i32 {
  const n = count(P | O) - 5;
  return n < 0 ? 0 : min(STAGES - 1, (n * STAGES) / 60);
}

/** 特徴の番号を feat に書き出す（学習用） */
export function features(P: u64, O: u64): i32 {
  let k = 0;
  const pv = flipV(P), ov = flipV(O), pt = transpose(P), ot = transpose(O), ptv = flipV(pt), otv = flipV(ot);
  const ph = flipH(P), oh = flipH(O), phv = flipV(ph), ohv = flipV(oh);
  feat[k++] = T_EDGE + edge(P, O); feat[k++] = T_EDGE + edge(pv, ov);
  feat[k++] = T_EDGE + edge(pt, ot); feat[k++] = T_EDGE + edge(ptv, otv);
  feat[k++] = T_CORNER + ix(c3(P), c3(O)); feat[k++] = T_CORNER + ix(c3(pv), c3(ov));
  feat[k++] = T_CORNER + ix(c3(ph), c3(oh)); feat[k++] = T_CORNER + ix(c3(phv), c3(ohv));
  for (let r: u64 = 1; r < 4; r++) {
    const b = T_ROW2 + (<i32>r - 1) * 6561;
    feat[k++] = b + row(P, O, r); feat[k++] = b + row(pv, ov, r);
    feat[k++] = b + row(pt, ot, r); feat[k++] = b + row(ptv, otv, r);
  }
  feat[k++] = T_D8 + dg(P, O, 0x8040201008040201, 0); feat[k++] = T_D8 + dg(pv, ov, 0x8040201008040201, 0);
  feat[k++] = T_D7 + dg(P, O, 0x0080402010080402, 1); feat[k++] = T_D7 + dg(pt, ot, 0x0080402010080402, 1);
  feat[k++] = T_D7 + dg(pv, ov, 0x0080402010080402, 1); feat[k++] = T_D7 + dg(ph, oh, 0x0080402010080402, 1);
  feat[k++] = T_D6 + dg(P, O, 0x0000804020100804, 2); feat[k++] = T_D6 + dg(pt, ot, 0x0000804020100804, 2);
  feat[k++] = T_D6 + dg(pv, ov, 0x0000804020100804, 2); feat[k++] = T_D6 + dg(ph, oh, 0x0000804020100804, 2);
  feat[k++] = T_D5 + dg(P, O, 0x0000008040201008, 3); feat[k++] = T_D5 + dg(pt, ot, 0x0000008040201008, 3);
  feat[k++] = T_D5 + dg(pv, ov, 0x0000008040201008, 3); feat[k++] = T_D5 + dg(ph, oh, 0x0000008040201008, 3);
  feat[k++] = T_D4 + dg(P, O, 0x0000000080402010, 4); feat[k++] = T_D4 + dg(pt, ot, 0x0000000080402010, 4);
  feat[k++] = T_D4 + dg(pv, ov, 0x0000000080402010, 4); feat[k++] = T_D4 + dg(ph, oh, 0x0000000080402010, 4);
  feat[k++] = T_MP + min(39, count(mobility(P, O))); feat[k++] = T_MO + min(39, count(mobility(O, P)));
  return stageOf(P, O);
}

@inline function w(b: usize, i: i32): i32 { return load<i8>(b + <usize>i); }

function evaluate(P: u64, O: u64): i32 {
  const b = changetype<usize>(weights) + <usize>(stageOf(P, O) * TABLE);
  const pv = flipV(P), ov = flipV(O), pt = transpose(P), ot = transpose(O), ptv = flipV(pt), otv = flipV(ot);
  const ph = flipH(P), oh = flipH(O), phv = flipV(ph), ohv = flipV(oh);
  let s = w(b, T_EDGE + edge(P, O)) + w(b, T_EDGE + edge(pv, ov)) + w(b, T_EDGE + edge(pt, ot)) + w(b, T_EDGE + edge(ptv, otv));
  s += w(b, T_CORNER + ix(c3(P), c3(O))) + w(b, T_CORNER + ix(c3(pv), c3(ov)))
    + w(b, T_CORNER + ix(c3(ph), c3(oh))) + w(b, T_CORNER + ix(c3(phv), c3(ohv)));
  s += w(b, T_ROW2 + row(P, O, 1)) + w(b, T_ROW2 + row(pv, ov, 1)) + w(b, T_ROW2 + row(pt, ot, 1)) + w(b, T_ROW2 + row(ptv, otv, 1));
  s += w(b, T_ROW3 + row(P, O, 2)) + w(b, T_ROW3 + row(pv, ov, 2)) + w(b, T_ROW3 + row(pt, ot, 2)) + w(b, T_ROW3 + row(ptv, otv, 2));
  s += w(b, T_ROW4 + row(P, O, 3)) + w(b, T_ROW4 + row(pv, ov, 3)) + w(b, T_ROW4 + row(pt, ot, 3)) + w(b, T_ROW4 + row(ptv, otv, 3));
  s += w(b, T_D8 + dg(P, O, 0x8040201008040201, 0)) + w(b, T_D8 + dg(pv, ov, 0x8040201008040201, 0));
  s += w(b, T_D7 + dg(P, O, 0x0080402010080402, 1)) + w(b, T_D7 + dg(pt, ot, 0x0080402010080402, 1))
    + w(b, T_D7 + dg(pv, ov, 0x0080402010080402, 1)) + w(b, T_D7 + dg(ph, oh, 0x0080402010080402, 1));
  s += w(b, T_D6 + dg(P, O, 0x0000804020100804, 2)) + w(b, T_D6 + dg(pt, ot, 0x0000804020100804, 2))
    + w(b, T_D6 + dg(pv, ov, 0x0000804020100804, 2)) + w(b, T_D6 + dg(ph, oh, 0x0000804020100804, 2));
  s += w(b, T_D5 + dg(P, O, 0x0000008040201008, 3)) + w(b, T_D5 + dg(pt, ot, 0x0000008040201008, 3))
    + w(b, T_D5 + dg(pv, ov, 0x0000008040201008, 3)) + w(b, T_D5 + dg(ph, oh, 0x0000008040201008, 3));
  s += w(b, T_D4 + dg(P, O, 0x0000000080402010, 4)) + w(b, T_D4 + dg(pt, ot, 0x0000000080402010, 4))
    + w(b, T_D4 + dg(pv, ov, 0x0000000080402010, 4)) + w(b, T_D4 + dg(ph, oh, 0x0000000080402010, 4));
  s += w(b, T_MP + min(39, count(mobility(P, O)))) + w(b, T_MO + min(39, count(mobility(O, P))));
  return max(-63 * SCALE, min(63 * SCALE, s));
}

// ---------- 置換表 ----------

const TT_BITS: i32 = 19;
const TT_SIZE: i32 = 1 << TT_BITS;
const tt = new StaticArray<u64>(TT_SIZE * 2);

@inline function hash(P: u64, O: u64): u64 {
  let h = P * 0x9e3779b97f4a7c15 + rotl(O * 0xc2b2ae3d27d4eb4f, 31);
  h ^= h >> 29; h *= 0xbf58476d1ce4e5b9; return h ^ (h >> 32);
}
@inline function slot(h: u64): i32 { return <i32>(h >> (64 - TT_BITS)) * 2; }
// 値16 | 深さ8 | 種類2 | 手7
@inline function pack(v: i32, d: i32, flag: i32, m: i32): u64 {
  return (<u64>(v + 32768)) | ((<u64>d) << 16) | ((<u64>flag) << 24) | ((<u64>(m + 1)) << 32);
}
@inline function eVal(e: u64): i32 { return <i32>(e & 0xffff) - 32768; }
@inline function eDepth(e: u64): i32 { return <i32>((e >> 16) & 255); }
@inline function eFlag(e: u64): i32 { return <i32>((e >> 24) & 3); }
@inline function eMove(e: u64): i32 { return <i32>((e >> 32) & 127) - 1; }

export function clear(): void { memory.fill(changetype<usize>(tt), 0, <usize>TT_SIZE * 16); }

// ---------- 探索 ----------

let nodes: i32 = 0;
let deadline: f64 = 0;
let stopped: bool = false;

@inline function tick(): void {
  nodes++;
  if ((nodes & 16383) == 0 && now() > deadline) stopped = true;
}

const CORNERS: u64 = 0x8100000000000081;
const XSQ: u64 = 0x0042000000004200;

const mvSq = new StaticArray<i32>(90 * 40);
const mvKey = new StaticArray<i32>(90 * 40);
const mvFl = new StaticArray<u64>(90 * 40);

/** 手を作って、良さそうな順のキーを付ける */
function generate(P: u64, O: u64, ply: i32, hashMove: i32, moves: u64, byEval: bool): i32 {
  const base = ply * 40;
  let n = 0;
  while (moves) {
    const s = <i32>ctz(moves);
    moves &= moves - 1;
    const f = flips(P, O, s);
    const bit: u64 = (<u64>1) << (<u64>s);
    const np = O & ~f, no = P | f | bit;
    const om = mobility(np, no);
    let key = -(count(om) + count(om & CORNERS)) * 16;
    if (bit & CORNERS) key += 90; else if (bit & XSQ) key -= 24;
    if (byEval) key -= evaluate(np, no);
    if (s == hashMove) key = 1 << 24;
    unchecked(mvSq[base + n] = s); unchecked(mvKey[base + n] = key); unchecked(mvFl[base + n] = f);
    n++;
  }
  return n;
}
@inline function pick(base: i32, i: i32, n: i32): void {
  let b = i;
  for (let j = i + 1; j < n; j++) if (unchecked(mvKey[base + j] > mvKey[base + b])) b = j;
  if (b != i) {
    const s = unchecked(mvSq[base + i]), k = unchecked(mvKey[base + i]), f = unchecked(mvFl[base + i]);
    unchecked(mvSq[base + i] = mvSq[base + b]); unchecked(mvKey[base + i] = mvKey[base + b]); unchecked(mvFl[base + i] = mvFl[base + b]);
    unchecked(mvSq[base + b] = s); unchecked(mvKey[base + b] = k); unchecked(mvFl[base + b] = f);
  }
}

function finalScore(P: u64, O: u64): i32 {
  const p = count(P), o = count(O);
  return (p - o) * SCALE;
}

function mid(P: u64, O: u64, depth: i32, alpha: i32, beta: i32, ply: i32, passed: bool): i32 {
  tick();
  if (stopped) return 0;
  const moves = mobility(P, O);
  if (!moves) {
    if (passed || !mobility(O, P)) return finalScore(P, O);
    return -mid(O, P, depth, -beta, -alpha, ply + 1, true);
  }
  if (depth <= 0) {
    // 残り6マス以下は学習した評価がないので、最後まで読み切る
    if (count(~(P | O)) > 6) return evaluate(P, O);
    return end(P, O, max(-65, alpha / SCALE - 1), min(65, beta / SCALE + 1), ply, passed) * SCALE;
  }

  const h = hash(P, O);
  const at = slot(h);
  let hm = -1;
  const a0 = alpha;
  if (unchecked(tt[at]) == h) {
    const e = unchecked(tt[at + 1]);
    hm = eMove(e);
    if (eDepth(e) >= depth && eDepth(e) < 100) {
      const v = eVal(e), fl = eFlag(e);
      if (fl == 0) return v;
      if (fl == 1 && v >= beta) return v;
      if (fl == 2 && v <= alpha) return v;
    }
  }
  const base = ply * 40;
  const n = generate(P, O, ply, hm, moves, depth >= 3);
  let best = -INF, bm = -1;
  for (let i = 0; i < n; i++) {
    pick(base, i, n);
    const s = unchecked(mvSq[base + i]), f = unchecked(mvFl[base + i]);
    const np = O & ~f, no = P | f | ((<u64>1) << (<u64>s));
    let v: i32;
    if (i == 0) v = -mid(np, no, depth - 1, -beta, -alpha, ply + 1, false);
    else {
      v = -mid(np, no, depth - 1, -alpha - 1, -alpha, ply + 1, false);
      if (v > alpha && v < beta && !stopped) v = -mid(np, no, depth - 1, -beta, -alpha, ply + 1, false);
    }
    if (stopped) return 0;
    if (v > best) { best = v; bm = s; if (v > alpha) { alpha = v; if (v >= beta) break; } }
  }
  unchecked(tt[at] = h);
  unchecked(tt[at + 1] = pack(best, depth, best <= a0 ? 2 : best >= beta ? 1 : 0, bm));
  return best;
}

const QUAD0: u64 = 0x000000000f0f0f0f, QUAD1: u64 = 0x00000000f0f0f0f0, QUAD2: u64 = 0x0f0f0f0f00000000, QUAD3: u64 = 0xf0f0f0f000000000;

/** 終盤の読み切り（返り値は石差） */
function end(P: u64, O: u64, alpha: i32, beta: i32, ply: i32, passed: bool): i32 {
  tick();
  if (stopped) return 0;
  const empty = ~(P | O);
  const ne = count(empty);
  const moves = mobility(P, O);
  if (!moves) {
    if (passed || !mobility(O, P)) return count(P) - count(O);
    return -end(O, P, -beta, -alpha, ply + 1, true);
  }
  if (ne == 1) {
    const f = count(flips(P, O, <i32>ctz(empty)));
    return count(P) - count(O) + 1 + 2 * f;
  }
  let best = -100;
  if (ne <= 6) {
    // 残りが少ないときは、奇数の空きがある区画から打つ（偶数理論）
    let odd: u64 = 0;
    if (count(empty & QUAD0) & 1) odd |= QUAD0;
    if (count(empty & QUAD1) & 1) odd |= QUAD1;
    if (count(empty & QUAD2) & 1) odd |= QUAD2;
    if (count(empty & QUAD3) & 1) odd |= QUAD3;
    for (let k = 0; k < 2; k++) {
      let m = k == 0 ? moves & odd : moves & ~odd;
      while (m) {
        const s = <i32>ctz(m);
        m &= m - 1;
        const f = flips(P, O, s);
        const v = -end(O & ~f, P | f | ((<u64>1) << (<u64>s)), -beta, -alpha, ply + 1, false);
        if (stopped) return 0;
        if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) return best; } }
      }
    }
    return best;
  }
  const h = hash(P, O);
  const at = slot(h);
  let hm = -1;
  const a0 = alpha;
  if (unchecked(tt[at]) == h) {
    const e = unchecked(tt[at + 1]);
    hm = eMove(e);
    if (eDepth(e) >= 100) {
      const v = eVal(e), fl = eFlag(e);
      if (fl == 0) return v;
      if (fl == 1 && v >= beta) return v;
      if (fl == 2 && v <= alpha) return v;
    }
  }
  const base = ply * 40;
  const n = generate(P, O, ply, hm, moves, ne >= 13);
  let bm = -1;
  for (let i = 0; i < n; i++) {
    pick(base, i, n);
    const s = unchecked(mvSq[base + i]), f = unchecked(mvFl[base + i]);
    const np = O & ~f, no = P | f | ((<u64>1) << (<u64>s));
    let v: i32;
    if (i == 0) v = -end(np, no, -beta, -alpha, ply + 1, false);
    else {
      v = -end(np, no, -alpha - 1, -alpha, ply + 1, false);
      if (v > alpha && v < beta && !stopped) v = -end(np, no, -beta, -alpha, ply + 1, false);
    }
    if (stopped) return 0;
    if (v > best) { best = v; bm = s; if (v > alpha) { alpha = v; if (v >= beta) break; } }
  }
  unchecked(tt[at] = h);
  unchecked(tt[at + 1] = pack(best, 100 + ne, best <= a0 ? 2 : best >= beta ? 1 : 0, bm));
  return best;
}

// ---------- 外から呼ぶ関数 ----------

export function resetClock(ms: f64): void { nodes = 0; stopped = false; deadline = now() + ms; }
export function wasStopped(): bool { return stopped; }
export function nodeCount(): i32 { return nodes; }
export function legal(P: u64, O: u64): u64 { return mobility(P, O); }
export function flipMask(P: u64, O: u64, sq: i32): u64 { return flips(P, O, sq); }
export function staticEval(P: u64, O: u64): i32 { return evaluate(P, O); }
export function searchMid(P: u64, O: u64, depth: i32, alpha: i32, beta: i32): i32 { return mid(P, O, depth, alpha, beta, 0, false); }
export function searchEnd(P: u64, O: u64, alpha: i32, beta: i32): i32 { return end(P, O, alpha, beta, 0, false); }
