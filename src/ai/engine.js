/** 思考エンジンの本体。画面に依存しないので Worker でも Node のテストでも動く */
import { BLACK, EMPTY } from '../core/rules.js';
import { LEVELS } from './levels.js';
import { wasm, weights } from './engine-data.js';

async function inflate(base64) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const U = (x) => BigInt.asUintN(64, x);
const pop = (x) => { let n = 0; for (let v = U(x); v; v &= v - 1n) n++; return n; };

export async function createEngine() {
  const [code, w] = await Promise.all([inflate(wasm), inflate(weights)]);
  const { instance } = await WebAssembly.instantiate(code, { env: { now: () => performance.now() } });
  const e = instance.exports;
  e.init();
  new Int8Array(e.memory.buffer, e.weightsPtr(), w.length).set(new Int8Array(w.buffer));
  e.clear();

  const toBits = (board, color) => {
    let P = 0n;
    let O = 0n;
    for (let s = 0; s < 64; s++) {
      if (board[s] === EMPTY) continue;
      if (board[s] === color) P |= 1n << BigInt(s);
      else O |= 1n << BigInt(s);
    }
    return [P, O];
  };
  const squares = (mask) => {
    const m = U(mask);
    const r = [];
    for (let s = 0; s < 64; s++) if ((m >> BigInt(s)) & 1n) r.push(s);
    return r;
  };
  const step = (P, O, s) => {
    const f = U(e.flipMask(P, O, s));
    return [U(O & ~f), U(P | f | (1n << BigInt(s)))];
  };

  /**
   * すべての合法手に点数（石差の予想）を付ける。深さを1手ずつ増やし、時間が来たら
   * 最後に読み終えた深さの結果を使う。margin より明らかに悪い手は大まかな点数でよい。
   */
  function scoreMoves(P, O, { depth, endgame, time, margin = 0 }) {
    const empties = 64 - pop(P | O);
    let list = squares(e.legal(P, O)).map((square) => ({ square, score: 0, pos: step(P, O, square) }));
    let reached = 0;
    let exact = false;
    e.resetClock(1e9); // 最初の1手読みは必ず終わらせる
    const pass = (search, unit) => {
      const out = [];
      let best = -Infinity;
      for (const m of list) {
        const floor = best === -Infinity ? -30000 : Math.floor((best - margin) * unit) - 1;
        const score = -search(m.pos[0], m.pos[1], -30000, -floor) / unit;
        if (e.wasStopped()) return false;
        out.push({ ...m, score });
        best = Math.max(best, score);
      }
      list = out.sort((a, b) => b.score - a.score);
      return true;
    };
    const maxDepth = Math.min(depth, empties);
    const midMax = empties <= endgame ? Math.min(maxDepth, 8) : maxDepth;
    for (let d = 1; d <= midMax; d++) {
      if (!pass((p, o, a, b) => e.searchMid(p, o, d - 1, a, b), 8)) break;
      if (d === 1) e.resetClock(time);
      reached = d;
    }
    if (empties <= endgame) {
      if (!e.wasStopped()) {
        const ok = pass((p, o, a, b) => e.searchEnd(p, o, Math.max(-65, a), Math.min(65, b)), 1);
        exact = ok;
        if (ok) reached = empties;
      }
      // 読み切れなかったときは、残り時間で中盤の読みを深める
      if (!exact) {
        e.resetClock(time * 0.4);
        for (let d = midMax + 1; d <= maxDepth; d++) {
          if (!pass((p, o, a, b) => e.searchMid(p, o, d - 1, a, b), 8)) break;
          reached = d;
        }
      }
    }
    return { moves: list.map(({ square, score }) => ({ square, score })), depth: reached, exact };
  }

  /** CPU の手を決める */
  function think(board, color, levelId, random = Math.random) {
    const level = LEVELS[Math.max(0, Math.min(4, levelId - 1))];
    const [P, O] = toBits(board, color);
    const moves = squares(e.legal(P, O));
    if (!moves.length) return null;
    if (moves.length === 1) return { square: moves[0], score: null };
    if (level.style === 'greedy') {
      // 入門：たくさん返せる手につい手が伸びる。隅の価値はまだよく分かっていない
      const scored = moves.map((s) => ({ square: s, score: pop(U(e.flipMask(P, O, s))) + random() * level.noise }));
      return { square: scored.sort((a, b) => b.score - a.score)[0].square, score: null };
    }
    const empties = 64 - pop(P | O);
    // 序盤はほぼ互角の手から選び、毎回同じ対局になるのを防ぐ
    const variety = level.id >= 4 && empties > 50 ? 0.9 : 0;
    const noise = Math.max(level.noise, variety);
    const r = scoreMoves(P, O, { ...level, margin: noise });
    const list = r.exact && level.id >= 4 ? r.moves
      : r.moves.map((m) => ({ ...m, key: m.score + (random() - 0.5) * 2 * noise })).sort((a, b) => b.key - a.key);
    return { square: list[0].square, score: list[0].score, depth: r.depth, exact: r.exact };
  }

  /** 形勢（黒から見た石差の予想）と、手番側の候補手 */
  function analyze(board, color, time = 700) {
    const [P, O] = toBits(board, color);
    const r = scoreMoves(P, O, { depth: 14, endgame: 18, time, margin: 3 });
    const best = r.moves[0]?.score ?? pop(P) - pop(O);
    return { moves: r.moves, black: color === BLACK ? best : -best, exact: r.exact };
  }

  return { think, analyze };
}
