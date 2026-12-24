/** Cloudflare Workers の入口と、1部屋を受け持つ Durable Object */
import { DurableObject } from 'cloudflare:workers';
import { CODE_CHARS, CODE_LENGTH, COLOR_CHOICES, act, createRoom, join, normalizeCode, view } from './room.js';

const HOUR = 3600 * 1000;
const WAIT_LIMIT = 2 * HOUR; // 相手が来ない部屋
const IDLE_LIMIT = 24 * HOUR; // 最後の操作から
const MAX_SOCKETS = 6;
const MAX_MESSAGE = 400;

const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const coin = () => (random(1)[0] & 1) === 1;
const newToken = () => [...random(18)].map((b) => b.toString(16).padStart(2, '0')).join('');
function newCode() {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const b = random(1)[0];
    if (b < 256 - (256 % CODE_CHARS.length)) code += CODE_CHARS[b % CODE_CHARS.length];
  }
  return code;
}
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // 生存確認には、部屋を起こさずに自動で返事をする
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // 読むだけなら保存領域は作られないので、でたらめな部屋コードで呼ばれても何も残らない
  load() { return this.ctx.storage.kv.get('room') ?? null; }

  save(room) { this.ctx.storage.kv.put('room', room); }

  async clear() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async open(code, { name, pref }) {
    if (this.load()) return null;
    const token = newToken();
    this.save(createRoom({ code, token, name, pref, coin: coin(), now: Date.now() }));
    await this.ctx.storage.setAlarm(Date.now() + WAIT_LIMIT);
    return token;
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ seat: null });
    if (!this.load()) this.reject(server, 'no_room', '部屋が見つかりません');
    else if (this.ctx.getWebSockets().length > MAX_SOCKETS) this.reject(server, 'room_full', '接続が多すぎます');
    return new Response(null, { status: 101, webSocket: client });
  }

  reject(ws, code, message) {
    ws.send(JSON.stringify({ type: 'closed', code, message }));
    ws.close(4000, code);
  }

  sockets(except) {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, seat: ws.deserializeAttachment()?.seat })).filter((s) => s.seat != null);
  }

  broadcast(room, except) {
    const list = this.sockets(except);
    const online = [0, 1].map((seat) => list.some((s) => s.seat === seat));
    for (const { ws, seat } of list) {
      try { ws.send(JSON.stringify(view(room, seat, online))); } catch { /* 切断の途中なら無視 */ }
    }
  }

  async webSocketMessage(ws, text) {
    let message;
    try { message = typeof text === 'string' && text.length <= MAX_MESSAGE ? JSON.parse(text) : null; } catch { message = null; }
    if (!message || typeof message !== 'object') return ws.close(4002, 'bad_message');
    let room = this.load();
    if (!room) return this.reject(ws, 'no_room', '部屋は終了しました');
    const info = ws.deserializeAttachment();

    // 短い間に大量に送ってくる接続は切る
    const now = Date.now();
    const count = now - (info.since ?? 0) < 10000 ? (info.count ?? 0) + 1 : 1;
    const next = { seat: info.seat, count, since: count === 1 ? now : info.since };
    ws.serializeAttachment(next);
    if (count > 40) return ws.close(4003, 'too_many');

    try {
      if (message.type === 'hello') {
        if (info.seat != null) return undefined;
        const r = join(room, { token: message.token, newToken: newToken(), name: message.name });
        // 同じ席の古い接続は閉じ、最後に開いた画面を使う
        for (const s of this.sockets(ws)) if (s.seat === r.seat) s.ws.close(4001, 'replaced');
        ws.serializeAttachment({ ...next, seat: r.seat });
        room = r.room;
        ws.send(JSON.stringify({ type: 'welcome', code: room.code, token: room.seats[r.seat].token }));
      } else if (info.seat == null) {
        return ws.close(4002, 'hello_first');
      } else {
        room = act(room, info.seat, message, coin());
      }
    } catch (e) {
      if (e?.name !== 'RuleError') throw e;
      if (info.seat == null) return this.reject(ws, e.code, e.message);
      ws.send(JSON.stringify({ type: 'error', code: e.code, message: e.message }));
      // 画面がずれていれば正しい局面に戻るよう、現在の状態も送る
      this.broadcast(room);
      return undefined;
    }
    if (message.type === 'leave' && room.seats.length < 2) { // 相手が来る前にやめた部屋はすぐ消す
      ws.close(1000, 'left');
      return this.clear();
    }
    room.activeAt = now;
    this.save(room);
    if (message.type === 'leave') ws.close(1000, 'left');
    this.broadcast(room, message.type === 'leave' ? ws : undefined);
    return undefined;
  }

  webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* すでに閉じている */ }
    const room = this.load();
    if (room && ws.deserializeAttachment()?.seat != null) this.broadcast(room, ws);
  }

  webSocketError(ws) { this.webSocketClose(ws, 1011); }

  /** 使われていない部屋を消す */
  async alarm() {
    const room = this.load();
    const until = room ? room.activeAt + (room.seats.length < 2 ? WAIT_LIMIT : IDLE_LIMIT) : 0;
    if (until > Date.now()) return this.ctx.storage.setAlarm(until);
    for (const ws of this.ctx.getWebSockets()) this.reject(ws, 'expired', '長い間使われなかったため、部屋を終了しました');
    return this.clear();
  }
}

/** ほかのサイトに埋め込まれた画面からの操作を断る。Windows版は app://game から来る */
function allowedOrigin(request, url) {
  const origin = request.headers.get('origin');
  return !origin || origin === url.origin || origin === 'app://game';
}

const cors = (request, response) => {
  if (request.headers.get('origin') === 'app://game') {
    response.headers.set('access-control-allow-origin', 'app://game');
    response.headers.set('access-control-allow-headers', 'content-type');
  }
  return response;
};

async function api(request, env, url) {
  if (!allowedOrigin(request, url)) return json({ error: 'forbidden' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (url.pathname === '/api/health') return json({ ok: true });

  const limited = async () => env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })).success;
  if (url.pathname === '/api/rooms' && request.method === 'POST') {
    if (await limited()) return json({ error: 'busy', message: '少し待ってからもう一度お試しください' }, 429);
    const text = await request.text();
    let body = null;
    try { if (text.length <= MAX_MESSAGE) body = JSON.parse(text); } catch { /* 下でまとめて断る */ }
    if (!body || !COLOR_CHOICES.includes(body.pref)) return json({ error: 'bad_request', message: '入力が正しくありません' }, 400);
    for (let i = 0; i < 6; i++) {
      const code = newCode();
      const token = await env.ROOMS.getByName(code).open(code, { name: body.name, pref: body.pref });
      if (token) return json({ code, token });
    }
    return json({ error: 'busy', message: '部屋を作れませんでした。もう一度お試しください' }, 503);
  }

  const m = /^\/api\/rooms\/([^/]{1,12})\/ws$/.exec(url.pathname);
  if (m) {
    if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket_only' }, 426);
    if (await limited()) return json({ error: 'busy' }, 429);
    const code = normalizeCode(m[1]);
    return code ? env.ROOMS.getByName(code).fetch(request) : json({ error: 'bad_code' }, 400);
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const response = await api(request, env, url);
    return response.status === 101 ? response : cors(request, response);
  },
};
