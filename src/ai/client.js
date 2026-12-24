/** 画面が止まらないよう、CPU の思考は別スレッド（Worker）で行う */
export class AI {
  constructor() {
    this.pending = new Map();
    this.next = 1;
    this.spawn();
  }

  spawn() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      const p = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error) p?.reject(new Error(data.error));
      else p?.resolve(data.result);
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'CPUを起動できませんでした'));
      this.pending.clear();
    };
  }

  call(method, ...args) {
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, method, args });
    });
  }

  think(game, level) { return this.call('think', game.board, game.turn, level); }

  analyze(board, color, time) { return this.call('analyze', board, color, time); }
}
