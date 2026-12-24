/**
 * リバーシのルール処理。
 * 画面・音・通信には一切依存しない純粋な関数だけを置く。
 * ブラウザ、Node.js、Cloudflare Workers のどこでもそのまま import できる。
 *
 * マスは 0〜63 の番号で表す（0 = a1 = 左奥、7 = h1、56 = a8、63 = h8）。
 */

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const INITIAL_RESERVE = 30;

const DIRECTIONS = [
  [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

export const opponent = (color) => (color === BLACK ? WHITE : BLACK);

const isColor = (v) => v === BLACK || v === WHITE;
export const isSquare = (v) => Number.isInteger(v) && v >= 0 && v < 64;

/** 27 → "d4" */
export function squareName(square) {
  return 'abcdefgh'[square & 7] + ((square >> 3) + 1);
}

/** "d4" → 27。読み取れなければ -1 */
export function parseSquare(name) {
  const m = /^([a-h])([1-8])$/i.exec(String(name).trim());
  return m ? 'abcdefgh'.indexOf(m[1].toLowerCase()) + (Number(m[2]) - 1) * 8 : -1;
}

export function initialBoard() {
  const board = new Array(64).fill(EMPTY);
  board[parseSquare('d4')] = WHITE;
  board[parseSquare('e5')] = WHITE;
  board[parseSquare('e4')] = BLACK;
  board[parseSquare('d5')] = BLACK;
  return board;
}

/**
 * 裏返る石の一覧。置けない場所なら空配列。
 * distance は置いた石からの距離で、裏返しの演出の順番に使う。
 */
export function flipsFor(board, square, color) {
  if (!isSquare(square) || !isColor(color) || board[square] !== EMPTY) return [];
  const enemy = opponent(color);
  const x0 = square & 7;
  const y0 = square >> 3;
  const flips = [];
  DIRECTIONS.forEach(([dx, dy], direction) => {
    const line = [];
    let x = x0 + dx;
    let y = y0 + dy;
    while (x >= 0 && x < 8 && y >= 0 && y < 8 && board[y * 8 + x] === enemy) {
      line.push({ square: y * 8 + x, direction, distance: line.length + 1 });
      x += dx;
      y += dy;
    }
    if (line.length && x >= 0 && x < 8 && y >= 0 && y < 8 && board[y * 8 + x] === color) {
      flips.push(...line);
    }
  });
  return flips.sort((a, b) => a.distance - b.distance || a.direction - b.direction);
}

export function legalSquares(board, color) {
  const result = [];
  for (let s = 0; s < 64; s++) {
    if (board[s] === EMPTY && flipsFor(board, s, color).length) result.push(s);
  }
  return result;
}

export function countDiscs(board) {
  let black = 0;
  let white = 0;
  for (const v of board) {
    if (v === BLACK) black++;
    else if (v === WHITE) white++;
  }
  return { black, white };
}

/**
 * 対局の状態。
 *   board    64マス
 *   turn     手番（終局後は null）
 *   reserves 持ち石 { 1: 黒, 2: 白 }
 *   moves    打った手 [{ square, color }]。パスは記録しない（盤面から決まるため）
 *   result   終局していれば { winner, reason, black, white }、対局中は null
 */
export function createGame() {
  return {
    board: initialBoard(),
    turn: BLACK,
    reserves: { [BLACK]: INITIAL_RESERVE, [WHITE]: INITIAL_RESERVE },
    moves: [],
    result: null,
  };
}

export function legalMoves(game) {
  return game.result ? [] : legalSquares(game.board, game.turn);
}

export class RuleError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}

function finish(board, reason, winner) {
  const { black, white } = countDiscs(board);
  const byCount = black === white ? EMPTY : black > white ? BLACK : WHITE;
  return { winner: winner ?? byCount, reason, black, white };
}

/**
 * 1手進める。元の game は変更せず、新しい状態と、起きた出来事の一覧を返す。
 * color には「打とうとしている側」を渡す。手番でなければ RuleError になるので、
 * サーバーは届いた手をそのまま渡すだけで検証できる。
 *
 * events:
 *   { type:'place', square, color, from }  from は石を出した側（持ち石切れなら相手）
 *   { type:'flip', square, color, direction, distance }
 *   { type:'pass', color }
 *   { type:'end', result }
 */
export function playMove(game, square, color = game.turn) {
  if (game.result) throw new RuleError('game_over', '対局は終わっています');
  if (color !== game.turn) throw new RuleError('not_your_turn', '手番ではありません');
  if (!isSquare(square)) throw new RuleError('bad_square', 'マスの指定が正しくありません');
  const flips = flipsFor(game.board, square, color);
  if (!flips.length) throw new RuleError('illegal_move', 'そこには打てません');

  const enemy = opponent(color);
  const board = game.board.slice();
  board[square] = color;
  for (const f of flips) board[f.square] = color;

  const from = game.reserves[color] > 0 ? color : enemy;
  const reserves = { ...game.reserves, [from]: game.reserves[from] - 1 };

  const events = [
    { type: 'place', square, color, from },
    ...flips.map((f) => ({ type: 'flip', color, ...f })),
  ];

  let turn = enemy;
  let result = null;
  if (!legalSquares(board, enemy).length) {
    if (legalSquares(board, color).length) {
      turn = color;
      events.push({ type: 'pass', color: enemy });
    } else {
      turn = null;
      result = finish(board, 'finished');
      events.push({ type: 'end', result });
    }
  }
  return {
    game: { board, turn, reserves, moves: [...game.moves, { square, color }], result },
    events,
  };
}

/** 投了。石の数に関係なく相手の勝ち */
export function resign(game, color) {
  if (game.result) throw new RuleError('game_over', '対局は終わっています');
  if (!isColor(color)) throw new RuleError('bad_color', '色の指定が正しくありません');
  return { ...game, turn: null, result: finish(game.board, 'resign', opponent(color)) };
}

/** 手順（マス番号の配列）から状態を作り直す。盤・手番・持ち石がすべて戻る */
export function replay(squares) {
  let game = createGame();
  for (const s of squares) game = playMove(game, s).game;
  return game;
}

/** 最初の count 手だけ打った状態に戻す */
export function rewind(game, count) {
  return replay(game.moves.slice(0, Math.max(0, count)).map((m) => m.square));
}

/** 保存・通信用の小さな形。盤面は入れず、手順だけを持つ（改ざんされた盤面を読み込まないため） */
export function serialize(game) {
  return {
    v: 1,
    moves: game.moves.map((m) => squareName(m.square)).join(''),
    resigned: game.result?.reason === 'resign' ? opponent(game.result.winner) : 0,
  };
}

/** serialize の逆。壊れたデータや反則の手が混じっていれば RuleError */
export function deserialize(data) {
  if (!data || data.v !== 1 || typeof data.moves !== 'string' || data.moves.length > 120
    || !/^([a-h][1-8])*$/.test(data.moves)) {
    throw new RuleError('bad_data', '対局データを読み取れません');
  }
  const game = replay((data.moves.match(/../g) ?? []).map(parseSquare));
  return isColor(data.resigned) && !game.result ? resign(game, data.resigned) : game;
}

/** 棋譜の表示用。パスも1行として入れる */
export function notation(game) {
  const rows = [];
  let state = createGame();
  game.moves.forEach((m, i) => {
    const step = playMove(state, m.square);
    rows.push({ type: 'move', number: i + 1, color: m.color, text: squareName(m.square), ply: i + 1 });
    for (const e of step.events) {
      if (e.type === 'pass') rows.push({ type: 'pass', color: e.color, text: 'パス', ply: i + 1 });
    }
    state = step.game;
  });
  return rows;
}
