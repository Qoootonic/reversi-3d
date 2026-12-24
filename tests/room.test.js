import test from 'node:test';
import assert from 'node:assert/strict';
import { BLACK, WHITE, deserialize, legalMoves, parseSquare as sq } from '../src/core/rules.js';
import { act, cleanName, colorOf, createRoom, join, normalizeCode, view } from '../server/room.js';

const code = (c) => (e) => e.name === 'RuleError' && e.code === c;
const open = (pref = 'black', coin = true) => join(
  createRoom({ code: 'ABCDE', token: 'host', name: 'あ', pref, coin, now: 0 }), { newToken: 'guest', name: 'い' }).room;
const move = (room, seat, name) => act(room, seat, { type: 'move', square: sq(name), ply: deserialize(room.game).moves.length }, true);

test('部屋は2人まで。合鍵があれば元の席に戻れる', () => {
  const r = open();
  assert.throws(() => join(r, { newToken: 'x', name: 'う' }), code('room_full'));
  assert.throws(() => join(r, { token: 'wrong', newToken: 'x' }), code('room_full'));
  assert.equal(join(r, { token: 'host' }).seat, 0);
  assert.equal(join(r, { token: 'guest' }).seat, 1);
});

test('色の指定：黒・白・ランダム', () => {
  assert.equal(colorOf(open('black'), 0), BLACK);
  assert.equal(colorOf(open('white'), 0), WHITE);
  assert.equal(colorOf(open('white'), 1), BLACK);
  assert.equal(colorOf(open('random', true), 0), BLACK);
  assert.equal(colorOf(open('random', false), 0), WHITE);
});

test('相手の手番・反則・古い手・おかしな値を断る', () => {
  const r = open();
  assert.throws(() => move(r, 1, 'd3'), code('not_your_turn'));
  assert.throws(() => move(r, 0, 'a1'), code('illegal_move'));
  assert.throws(() => act(r, 0, { type: 'move', square: sq('d3'), ply: 5 }), code('stale'));
  assert.throws(() => act(r, 0, { type: 'move', square: '19', ply: 0 }), code('bad_square'));
  assert.throws(() => act(r, 0, { type: 'hack' }), code('bad_request'));
  const alone = createRoom({ code: 'ABCDE', token: 't', name: '', pref: 'black', coin: true, now: 0 });
  assert.throws(() => move(alone, 0, 'd3'), code('waiting'));
});

test('待ったは相手が認めたときだけ、頼んだ側の手番に戻る', () => {
  let r = move(move(open(), 0, 'd3'), 1, 'c3');
  assert.throws(() => act(open(), 0, { type: 'undo' }), code('no_move'));
  r = act(r, 0, { type: 'undo' });
  assert.throws(() => act(r, 0, { type: 'undo-reply', ok: true }), code('stale'), '自分では認められない');
  assert.equal(deserialize(act(r, 1, { type: 'undo-reply', ok: false }).game).moves.length, 2);
  const g = deserialize(act(r, 1, { type: 'undo-reply', ok: true }).game);
  assert.equal(g.moves.length, 0);
  assert.equal(g.turn, BLACK);
  assert.equal(move(r, 0, legalName(r)).undo, null, '次の手が打たれたら申し込みは消える');
});
const legalName = (r) => { const s = legalMoves(deserialize(r.game))[0]; return 'abcdefgh'[s & 7] + ((s >> 3) + 1); };

test('投了と再戦：2人とも望んだときだけ次の対局になる', () => {
  let r = open();
  assert.throws(() => act(r, 0, { type: 'rematch' }), code('playing'));
  r = act(r, 0, { type: 'resign' });
  assert.equal(deserialize(r.game).result.winner, WHITE);
  r = act(r, 0, { type: 'rematch' });
  assert.equal(r.round, 1);
  assert.equal(act(r, 0, { type: 'rematch' }).round, 1, '1人で2回押しても始まらない');
  r = act(r, 1, { type: 'rematch' });
  assert.equal(r.round, 2);
  assert.equal(deserialize(r.game).moves.length, 0);
});

test('相手に渡す情報に合鍵が含まれない。退室は相手に伝わり、戻れば消える', () => {
  let r = act(open(), 0, { type: 'leave' });
  const v = view(r, 1, [false, true]);
  assert.ok(!/host|guest/.test(JSON.stringify(v)));
  assert.deepEqual(v.opponent, { name: 'あ', online: false, left: true });
  r = join(r, { token: 'host' }).room;
  assert.equal(view(r, 1, [true, true]).opponent.left, false);
});

test('部屋コードとニックネームの整形', () => {
  assert.equal(normalizeCode(' ab-cde '), 'ABCDE');
  for (const bad of ['', 'ABCD', 'ABCDEF', 'ABCD0', 'ABCDO', null, {}]) assert.equal(normalizeCode(bad), null);
  assert.equal(cleanName('  a\u202Eb\n c  '), 'ab c');
  assert.equal(cleanName(''), '名無し');
  assert.equal(cleanName({}), '名無し');
  assert.equal([...cleanName('🎲'.repeat(40))].length, 12);
});
