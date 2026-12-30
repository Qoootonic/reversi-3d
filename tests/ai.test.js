import test from 'node:test';
import assert from 'node:assert/strict';
import { BLACK, WHITE, countDiscs, createGame, legalMoves, legalSquares, flipsFor, opponent, playMove } from '../src/core/rules.js';
import { createEngine } from '../src/ai/engine.js';
import { findReversals } from '../src/ui/graph.js';

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const engine = await createEngine();
const randomGame = (rand, plies) => {
  let g = createGame();
  while (!g.result && g.moves.length < plies) {
    const m = legalMoves(g);
    g = playMove(g, m[Math.floor(rand() * m.length)]).game;
  }
  return g;
};

test('どの強さでも、必ずルールどおりの手を返す', () => {
  const rand = rng(1);
  for (let level = 1; level <= 5; level++) {
    for (let i = 0; i < 12; i++) {
      const g = randomGame(rand, Math.floor(rand() * 58));
      if (g.result) continue;
      assert.ok(legalMoves(g).includes(engine.think(g.board, g.turn, level, rand).square));
    }
  }
});

test('終盤の読み切りが、総当たりの答えと一致する', () => {
  const brute = (board, color, passed) => {
    const moves = legalSquares(board, color);
    if (!moves.length) {
      if (passed) { const c = countDiscs(board); return (c.black - c.white) * (color === BLACK ? 1 : -1); }
      return -brute(board, opponent(color), true);
    }
    return Math.max(...moves.map((m) => {
      const b = board.slice();
      b[m] = color;
      for (const f of flipsFor(board, m, color)) b[f.square] = color;
      return -brute(b, opponent(color), false);
    }));
  };
  const rand = rng(3);
  for (let i = 0; i < 25; i++) {
    const g = randomGame(rand, 53);
    if (g.result) continue;
    const r = engine.analyze(g.board, g.turn, 5000);
    assert.equal(r.exact, true);
    assert.equal(r.black, brute(g.board, g.turn, false) * (g.turn === BLACK ? 1 : -1));
  }
});

test('時間切れになっても、形勢の予想が 0 に化けない', () => {
  // 角を取り続けて大差がついた対局。以前は45手目で互角と表示されていた
  let g = createGame();
  while (g.moves.length < 45) {
    const l = legalMoves(g);
    g = playMove(g, l.find((s) => [0, 7, 56, 63].includes(s)) ?? l[(g.moves.length * 5) % l.length]).game;
  }
  for (const time of [5, 20, 45, 2000]) assert.ok(engine.analyze(g.board, g.turn, time).black < -25);
});

test('強い段階ほど強い（1つ下の段階に勝ち越す）', () => {
  const rand = rng(5);
  const play = (a, b) => {
    let g = randomGame(rand, 4);
    while (!g.result) g = playMove(g, engine.think(g.board, g.turn, g.turn === BLACK ? a : b, rand).square).game;
    return Math.sign(g.result.black - g.result.white);
  };
  for (const [weak, strong] of [[1, 2], [2, 3], [3, 4], [4, 5]]) {
    let score = 0;
    for (let i = 0; i < 8; i++) score += play(strong, weak) - play(weak, strong);
    assert.ok(score > 0, `段階${strong} が 段階${weak} に勝ち越す（${score}）`);
  }
});

test('逆転した手の検出：続かない揺れは数えない', () => {
  assert.deepEqual(findReversals([0, 2, 3, -2, 4, 5, 6, 3, -4, -5, -6, -8]), [{ ply: 8, to: -1 }]);
  assert.deepEqual(findReversals([0, 0.5, -0.5, 0.4]), []);
  assert.deepEqual(findReversals([0, 3, 3, 3, 3, -2]), [{ ply: 5, to: -1 }]);
});
