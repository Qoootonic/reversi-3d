/**
 * ネット対戦の部屋の処理。通信や保存には触れない純粋な関数だけを置く。
 * 手の判定は画面側と同じ src/core/rules.js を使い、届いた手は必ずここで検証する。
 */
import {
  BLACK, WHITE, RuleError, createGame, deserialize, opponent, playMove, resign, rewind, serialize,
} from '../src/core/rules.js';

export const CODE_LENGTH = 5;
// 読み間違えやすい 0/O、1/I/L は使わない
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const NAME_LENGTH = 12;

const fail = (code, message) => { throw new RuleError(code, message); };

export function normalizeCode(value) {
  const code = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_CHARS.includes(c)) ? code : null;
}

/** ニックネーム。制御文字や向きを変える文字を取り除き、長さを制限する */
export function cleanName(value) {
  const s = typeof value === 'string' ? value.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim() : '';
  return [...s].slice(0, NAME_LENGTH).join('') || '名無し';
}

export const COLOR_CHOICES = ['black', 'white', 'random'];
const drawColor = (pref, coin) => (pref === 'black' ? BLACK : pref === 'white' ? WHITE : coin ? BLACK : WHITE);

/** token は席の合鍵。同じ端末が戻ってきたことを確かめるためだけに使う */
export function createRoom({ code, token, name, pref, coin, now }) {
  if (!COLOR_CHOICES.includes(pref)) fail('bad_request', '色の指定が正しくありません');
  return {
    code, pref, round: 1, createdAt: now, activeAt: now,
    hostColor: drawColor(pref, coin),
    seats: [{ token, name: cleanName(name), left: false }],
    game: serialize(createGame()),
    undo: null, // 待ったを頼んでいる席
    rematch: [false, false],
  };
}

export const seatOf = (room, token) => (typeof token === 'string' && token ? room.seats.findIndex((s) => s.token === token) : -1);
export const colorOf = (room, seat) => (seat === 0 ? room.hostColor : opponent(room.hostColor));

/** 席に着く。合鍵が合えば元の席へ戻り、なければ空いている席に入る。3人目は入れない */
export function join(room, { token, newToken, name }) {
  const back = seatOf(room, token);
  if (back >= 0) {
    const seats = room.seats.map((s, i) => (i === back ? { ...s, left: false } : s));
    return { room: { ...room, seats }, seat: back };
  }
  if (room.seats.length >= 2) fail('room_full', 'この部屋にはすでに2人います');
  return { room: { ...room, seats: [...room.seats, { token: newToken, name: cleanName(name), left: false }] }, seat: 1 };
}

/** 待ったで戻る先：頼んだ側が最後に打つ直前 */
function undoTarget(game, color) {
  for (let i = game.moves.length - 1; i >= 0; i--) if (game.moves[i].color === color) return i;
  return -1;
}

/** 席 seat から届いた操作を検証して反映する。認められなければ RuleError */
export function act(room, seat, message, coin) {
  const game = deserialize(room.game);
  const color = colorOf(room, seat);
  const other = 1 - seat;
  if (message.type === 'leave') {
    return { ...room, undo: null, rematch: [false, false], seats: room.seats.map((s, i) => (i === seat ? { ...s, left: true } : s)) };
  }
  if (room.seats.length < 2) fail('waiting', '相手がまだ来ていません');

  switch (message.type) {
    case 'move': {
      // 手数が合わない手（二重送信や、待った直後に届いた古い手）は受け付けない
      if (message.ply !== game.moves.length) fail('stale', '局面が変わっています');
      return { ...room, undo: null, game: serialize(playMove(game, message.square, color).game) };
    }
    case 'resign':
      return { ...room, undo: null, game: serialize(resign(game, color)) };
    case 'undo': {
      if (game.result) fail('game_over', '対局は終わっています');
      if (room.undo != null) fail('busy', '待ったの返事を待っています');
      if (undoTarget(game, color) < 0) fail('no_move', 'まだ戻せる手がありません');
      return { ...room, undo: seat };
    }
    case 'undo-reply': {
      if (room.undo !== other) fail('stale', '待ったの申し込みはありません');
      if (message.ok !== true) return { ...room, undo: null };
      return { ...room, undo: null, game: serialize(rewind(game, undoTarget(game, colorOf(room, other)))) };
    }
    case 'rematch': {
      if (!game.result) fail('playing', '対局はまだ終わっていません');
      const rematch = room.rematch.map((v, i) => v || i === seat);
      if (!rematch.every(Boolean)) return { ...room, rematch };
      return {
        ...room, rematch: [false, false], round: room.round + 1,
        hostColor: drawColor(room.pref, coin), game: serialize(createGame()),
      };
    }
    default:
      return fail('bad_request', '分からない操作です');
  }
}

/** 相手に見せてよい情報だけを、受け取る人の視点でまとめる（合鍵は含めない） */
export function view(room, seat, online) {
  const other = room.seats[1 - seat];
  return {
    type: 'state', code: room.code, round: room.round, color: colorOf(room, seat), game: room.game,
    you: room.seats[seat].name,
    opponent: other ? { name: other.name, online: online[1 - seat], left: other.left } : null,
    undo: room.undo == null ? null : room.undo === seat ? 'you' : 'opponent',
    rematch: { you: room.rematch[seat], opponent: room.rematch[1 - seat] },
  };
}
