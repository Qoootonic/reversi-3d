/** 部屋との通信。切れたら同じ席へ自動でつなぎ直す。局面の判断はサーバーに任せる */

// Windows版が使うサーバー。Web版は自分が置かれているアドレスを使うので関係ない
const DESKTOP_SERVER = 'https://reversi-3d.kimu22734121.workers.dev';
const origin = location.protocol === 'app:' ? DESKTOP_SERVER : location.origin;

/** ネット対戦のサーバーがある場所で開かれているか */
export async function onlineAvailable() {
  if (!/^https?:/.test(origin)) return false;
  for (let wait = 2000; ; wait = Math.min(60000, wait * 2)) {
    try {
      const r = await fetch(`${origin}/api/health`, { cache: 'no-store' });
      // 返事はあるがサーバーの答えでなければ、ネット対戦のない場所に置かれている
      if (r.status < 500 && r.status !== 429) return r.ok && (await r.json().catch(() => ({}))).ok === true;
    } catch { /* 通信できないときは、間をあけて確かめ直す */ }
    await new Promise((resolve) => { setTimeout(resolve, wait); });
  }
}

export async function createRoom(name, pref) {
  const r = await fetch(`${origin}/api/rooms`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, pref }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message ?? '部屋を作れませんでした');
  return data;
}

// 部屋コードは # のあとに置く。通信の記録に残らない
export const inviteLink = (code) => `${origin}/#room=${code}`;
export const codeFromHash = () => /^#room=([A-Za-z0-9]{5})$/.exec(location.hash)?.[1].toUpperCase() ?? null;

export class RoomClient extends EventTarget {
  constructor({ code, token, name }) {
    super();
    Object.assign(this, { code, token, name });
    this.tries = 0;
    this.stopped = false;
    this.wake = () => { if (!document.hidden && !this.stopped) this.check(); };
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
    this.connect();
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  connect() {
    clearTimeout(this.retry);
    const ws = new WebSocket(`${origin.replace(/^http/, 'ws')}/api/rooms/${this.code}/ws`);
    this.ws = ws;
    this.heard = Date.now();
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: this.token, name: this.name }));
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws) return;
      this.heard = Date.now();
      if (data === 'pong') return;
      const m = JSON.parse(data);
      if (m.type === 'welcome') {
        this.tries = 0;
        this.token = m.token;
        this.ready = true;
        this.emit('welcome', m);
        this.emit('link', true);
      } else if (m.type === 'closed') {
        this.stop();
        this.emit('closed', m);
      } else this.emit(m.type, m);
    };
    ws.onclose = ({ code }) => { if (this.ws === ws) this.lost(code); };
    clearInterval(this.timer);
    this.timer = setInterval(() => this.check(), 15000);
  }

  /** 返事が途絶えていたら切れたとみなす（スマホの復帰直後など、切断が通知されない場合のため） */
  check() {
    if (this.stopped) return;
    if (this.ws?.readyState === WebSocket.OPEN) {
      const asked = Date.now();
      const ws = this.ws;
      ws.send('ping');
      setTimeout(() => {
        if (this.ws === ws && !this.stopped && this.heard < asked) this.lost(4999);
      }, 6000);
    } else if (this.ws?.readyState !== WebSocket.CONNECTING) {
      this.connect();
    }
  }

  lost(code) {
    const old = this.ws;
    this.ws = null;
    this.ready = false;
    clearInterval(this.timer);
    try { old?.close(); } catch { /* すでに閉じている */ }
    if (this.stopped) return;
    if (code === 4001) {
      this.stop();
      this.emit('closed', { code: 'replaced', message: '別の画面で同じ部屋を開いたため、こちらの接続を終えました' });
      return;
    }
    this.emit('link', false);
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), Math.min(8000, 600 * 1.7 ** this.tries++) * (0.8 + Math.random() * 0.4));
  }

  send(message) {
    if (!this.ready || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(message));
    return true;
  }

  stop() {
    this.stopped = true;
    this.ready = false;
    clearTimeout(this.retry);
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(1000); } catch { /* すでに閉じている */ }
  }

  leave() {
    this.send({ type: 'leave' });
    this.stop();
  }
}
