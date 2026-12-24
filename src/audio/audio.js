/** BGM と効果音。最初の操作のあとで音を出し始める（ブラウザの決まりのため） */
const base = import.meta.env.BASE_URL;
const SOUNDS = ['place', 'flip', 'lift', 'count', 'button', 'result'];

export class Audio {
  constructor(settings) {
    this.settings = settings;
    this.buffers = {};
  }

  /** クリックやタップの処理の中から呼ぶ */
  async unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    // iPhone の消音スイッチが入っていても、音量設定に従って鳴らす
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const ctx = (this.ctx = new Ctx());
    ctx.resume();
    this.sfx = ctx.createGain();
    this.bgm = ctx.createGain();
    this.duck = ctx.createGain();
    this.sfx.connect(ctx.destination);
    this.bgm.connect(this.duck).connect(ctx.destination);
    this.bgm.gain.value = 0;
    this.apply();
    const load = async (file) => ctx.decodeAudioData(await (await fetch(`${base}audio/${file}`)).arrayBuffer());
    SOUNDS.forEach((n) => load(`${n}.wav`).then((b) => { this.buffers[n] = b; }).catch(() => {}));
    load('bgm.mp3').then((b) => {
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.loop = true;
      src.connect(this.bgm);
      src.start();
    }).catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend();
      else ctx.resume();
    });
  }

  apply() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(s.sfxOn ? (s.sfxVolume / 100) ** 1.6 * 1.3 : 0, t, 0.03);
    this.bgm.gain.setTargetAtTime(s.bgmOn ? (s.bgmVolume / 100) ** 1.6 * 1.6 : 0, t, 0.5);
  }

  play(name, { pan = 0, step = 0 } = {}) {
    if (!this.ctx || !this.buffers[name] || !this.settings.sfxOn) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[name];
    // 毎回わずかに音程と強さを変え、同じ音の繰り返しに聞こえないようにする
    const jitter = name === 'result' || name === 'button' ? 0 : 0.05;
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * jitter + (name === 'flip' ? Math.min(step, 6) * 0.018 : 0);
    const g = ctx.createGain();
    g.gain.value = 0.86 + Math.random() * 0.14;
    src.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.6, Math.min(0.6, pan));
      g.connect(p).connect(this.sfx);
    } else g.connect(this.sfx);
    src.start();
  }
}
