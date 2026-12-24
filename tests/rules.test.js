import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACK, WHITE, EMPTY, RuleError, countDiscs, createGame, deserialize, flipsFor, legalMoves, legalSquares,
  notation, opponent, parseSquare as sq, playMove, replay, resign, rewind, serialize, squareName,
} from '../src/core/rules.js';

const boardOf = (rows) => rows.join('').split('').map((c) => ({ '.': EMPTY, B: BLACK, W: WHITE })[c]);
const gameOf = (rows, turn, reserves = { [BLACK]: 10, [WHITE]: 10 }) => (
  { board: boardOf(rows), turn, reserves, moves: [], result: null });
const code = (c) => (e) => e instanceof RuleError && e.code === c;

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('初期配置：黒が先手、持ち石は30個ずつ', () => {
  const g = createGame();
  assert.deepEqual(countDiscs(g.board), { black: 2, white: 2 });
  assert.equal(g.turn, BLACK);
  assert.deepEqual(g.reserves, { [BLACK]: 30, [WHITE]: 30 });
  assert.deepEqual(legalMoves(g).map(squareName), ['d3', 'c4', 'f5', 'e6']);
});

test('座標の変換が往復で一致する', () => {
  for (let s = 0; s < 64; s++) assert.equal(sq(squareName(s)), s);
  assert.equal(sq('i9'), -1);
  assert.equal(sq(''), -1);
});

// 合法手生成の正しさを、広く知られている perft の値（手順の総数）と照合する
test('perft：深さ1〜7の局面数が既知の値と一致する', () => {
  const perft = (board, color, depth, passed) => {
    if (!depth) return 1;
    const moves = legalSquares(board, color);
    if (!moves.length) return passed ? 1 : perft(board, opponent(color), depth - 1, true);
    let n = 0;
    for (const m of moves) {
      const b = board.slice();
      b[m] = color;
      for (const f of flipsFor(board, m, color)) b[f.square] = color;
      n += perft(b, opponent(color), depth - 1, false);
    }
    return n;
  };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => perft(createGame().board, BLACK, d, false)),
    [4, 12, 56, 244, 1396, 8200, 55092]);
});

test('8方向すべてを同時に裏返し、近い石から順に返る', () => {
  const b = boardOf(['B..B..B.', '.W.W.W..', '..WWW...', 'BWW.WWWB', '..WWW...', '.W.W.W..', 'B..W..B.', '...B....']);
  const flips = flipsFor(b, sq('d4'), BLACK);
  assert.equal(new Set(flips.map((f) => f.direction)).size, 8);
  assert.equal(flips.length, 18);
  for (let i = 1; i < flips.length; i++) assert.ok(flips[i].distance >= flips[i - 1].distance);
});

test('盤の端で折り返して挟んだことにならない', () => {
  const b = boardOf(['......BW', 'W.......', 'B.......', '........', '........', '........', '........', '........']);
  assert.equal(flipsFor(b, sq('b2'), BLACK).length, 0);
  assert.equal(flipsFor(b, sq('h2'), BLACK).length, 0);
});

test('反則の手・手番違い・不正な値を拒否し、元の状態は変わらない', () => {
  const g = createGame();
  const before = JSON.stringify(g);
  assert.throws(() => playMove(g, sq('a1')), code('illegal_move'));
  assert.throws(() => playMove(g, sq('d4')), code('illegal_move'));
  assert.throws(() => playMove(g, sq('d3'), WHITE), code('not_your_turn'));
  for (const bad of [-1, 64, 1.5, '19', null, undefined, NaN, {}]) {
    assert.throws(() => playMove(g, bad), code('bad_square'));
  }
  playMove(g, sq('d3'));
  assert.equal(JSON.stringify(g), before);
});

test('相手に打てる場所がなければ自動でパスし、同じ側が続けて打つ', () => {
  // 黒が c1 に打つと白は打てないが、黒は c3 に打てる
  const { game, events } = playMove(gameOf(
    ['BW......', '........', 'BW......', '........', '........', '........', '........', '........'], BLACK), sq('c1'));
  assert.equal(game.turn, BLACK);
  assert.deepEqual(events.at(-1), { type: 'pass', color: WHITE });
  assert.equal(game.result, null);
});

test('両者とも打てなくなったら、空きマスがあっても終局する', () => {
  const { game, events } = playMove(gameOf(
    ['BW......', '........', '........', '........', '........', '........', '........', '........'], BLACK), sq('c1'));
  assert.equal(game.turn, null);
  assert.deepEqual(game.result, { winner: BLACK, reason: 'finished', black: 3, white: 0 });
  assert.equal(events.at(-1).type, 'end');
  assert.throws(() => playMove(game, sq('d1')), code('game_over'));
});

test('石の数が同じなら引き分け', () => {
  const { game } = playMove(gameOf(
    ['BW......', '........', '........', '........', '........', '........', '........', 'WWW.....'], BLACK), sq('c1'));
  assert.deepEqual([game.result.black, game.result.white, game.result.winner], [3, 3, EMPTY]);
});

test('持ち石は打つたびに1個減り、0個なら相手の石をもらって打つ', () => {
  const rows = ['BW......', '........', 'BW......', '........', '........', '........', '........', '........'];
  const own = playMove(gameOf(rows, BLACK, { [BLACK]: 1, [WHITE]: 5 }), sq('c1'));
  assert.equal(own.events[0].from, BLACK);
  assert.deepEqual(own.game.reserves, { [BLACK]: 0, [WHITE]: 5 });
  const lent = playMove(own.game, sq('c3'));
  assert.equal(lent.events[0].from, WHITE);
  assert.equal(lent.events[0].color, BLACK);
  assert.deepEqual(lent.game.reserves, { [BLACK]: 0, [WHITE]: 4 });
});

test('投了は石の数に関係なく相手の勝ち', () => {
  const g = resign(createGame(), BLACK);
  assert.equal(g.result.winner, WHITE);
  assert.equal(g.result.reason, 'resign');
  assert.throws(() => resign(g, WHITE), code('game_over'));
  assert.throws(() => resign(createGame(), 9), code('bad_color'));
});

test('ランダムな500局：石と持ち石の合計は常に64、保存・待ったで完全に元へ戻る', () => {
  const rand = rng(2024);
  let passes = 0;
  let borrowed = 0;
  for (let n = 0; n < 500; n++) {
    let g = createGame();
    const history = [g];
    while (!g.result) {
      const moves = legalMoves(g);
      assert.ok(moves.length, '手番の側は必ず打てる');
      const step = playMove(g, moves[Math.floor(rand() * moves.length)]);
      passes += step.events.filter((e) => e.type === 'pass').length;
      const p = step.events[0];
      if (p.from !== p.color) { borrowed++; assert.equal(g.reserves[p.color], 0); }
      g = step.game;
      const { black, white } = countDiscs(g.board);
      assert.equal(black + white + g.reserves[BLACK] + g.reserves[WHITE], 64);
      assert.ok(g.reserves[BLACK] >= 0 && g.reserves[WHITE] >= 0);
      history.push(g);
    }
    assert.equal(legalSquares(g.board, BLACK).length + legalSquares(g.board, WHITE).length, 0);
    assert.deepEqual(deserialize(JSON.parse(JSON.stringify(serialize(g)))), g);
    const k = Math.floor(rand() * history.length);
    assert.deepEqual(rewind(g, k), history[k]);
  }
  assert.ok(passes > 0 && borrowed > 0, 'パスと石のやり取りが実際に起きている');
});

test('壊れた保存データを拒否する', () => {
  for (const bad of [null, {}, { v: 2, moves: '' }, { v: 1, moves: 'a1' }, { v: 1, moves: 'd3x' }, { v: 1, moves: 5 }]) {
    assert.throws(() => deserialize(bad), RuleError);
  }
  const resigned = resign(replay([sq('d3')]), WHITE);
  assert.deepEqual(deserialize(serialize(resigned)), resigned);
});

test('棋譜にパスの行が入る', () => {
  const rand = rng(7);
  for (let n = 0; n < 200; n++) {
    let g = createGame();
    let passes = 0;
    while (!g.result) {
      const m = legalMoves(g);
      const step = playMove(g, m[Math.floor(rand() * m.length)]);
      passes += step.events.filter((e) => e.type === 'pass').length;
      g = step.game;
    }
    assert.equal(notation(g).filter((r) => r.type === 'pass').length, passes);
  }
});
