import {
  BLACK, WHITE, countDiscs, createGame, deserialize, legalMoves, notation, opponent, playMove, resign, rewind,
  serialize, squareName,
} from './core/rules.js';
import { LEVELS } from './ai/levels.js';
import { drawGraph, leadText } from './ui/graph.js';
import { icons } from './ui/icons.js';
import {
  closeDialog, confirmDialog, dialogOpen, newGameDialog, openDialog, saveDialog, settingsDialog,
} from './ui/dialogs.js';
import { saveRoom, loadAuto, loadSlots, saveAuto, saveSettings, saveSlot } from './store.js';

const $ = (id) => document.getElementById(id);
const colorName = (c) => (c === BLACK ? '黒' : '白');
const discClass = (c) => (c === BLACK ? 'b' : 'w');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

const MENU = [
  ['new', '新規対局'], ['save', '保存・読込'], ['undo', '待った'], ['resume', '再開'], ['hint', 'ヒント'],
  ['judge', '形勢'], ['resign', '投了'], ['settings', '設定'], ['exit', '終了'],
];

/** 対局の進行役。ルール（core）・3D画面（stage）・CPU（ai）・音をつなぐ */
export class GameController {
  constructor({ stage, ai, audio, settings }) {
    Object.assign(this, { stage, ai, audio, settings });
    this.game = createGame();
    this.session = { mode: 'cpu', color: BLACK, level: 1 };
    this.viewPly = null; // 棋譜を見ているときの手数
    this.run = 0; // 進行の世代。待ったや新規で古い処理を無効にする
    this.active = false;
    this.locked = true;
    this.judgeOn = false;
    this.shown = null;
    this.bind();
  }

  // ---------- 画面との結び付け ----------

  bind() {
    $('menu').innerHTML = MENU.map(([k, t]) => `<button data-menu="${k}">${icons[k]}<span>${t}</span></button>`).join('');
    for (const b of document.querySelectorAll('[data-nav]')) b.innerHTML = icons[b.dataset.nav];
    $('view-reset').innerHTML = icons.camera;
    $('menu').addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu]');
      if (b && !b.disabled) this[`menu_${b.dataset.menu}`]();
    });
    $('nav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-nav]');
      if (!b) return;
      const n = this.game.moves.length;
      const p = this.viewPly ?? n;
      this.browse({ first: 0, prev: p - 1, next: p + 1, last: n }[b.dataset.nav]);
    });
    $('moves').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ply]');
      if (b) this.browse(Number(b.dataset.ply));
    });
    $('view-reset').addEventListener('click', () => this.stage.moveCamera('home', 700));
    $('count').addEventListener('click', () => this.skipCount?.());
    this.stage.addEventListener('tap', (e) => this.tap(e.detail.square));
    this.stage.addEventListener('sound', (e) => this.audio.play(e.detail.name, e.detail));
    addEventListener('resize', () => this.layout());
  }

  /** 左右のパネルを除いた範囲を3D画面に伝え、盤をその中央に収める */
  layout() {
    const w = innerWidth;
    const h = innerHeight;
    const side = $('side').getBoundingClientRect();
    const menu = $('menu').getBoundingClientRect();
    if (h > w && w <= 640) {
      this.stage.setInsets({ left: 6, right: 6, top: side.bottom + 34, bottom: h - menu.top + 50 });
    } else {
      this.stage.setInsets({
        left: side.right + 8, right: w - menu.left + 8, top: Math.max(26, h * 0.085), bottom: Math.max(6, h * 0.022),
      });
    }
  }

  message(text, ms = 1800) {
    clearTimeout(this.messageTimer);
    $('message').textContent = text;
    $('message').classList.toggle('show', !!text);
    if (text && ms) this.messageTimer = setTimeout(() => $('message').classList.remove('show'), ms);
  }

  isHuman(color) { return this.session.mode === 'two' || this.session.color === color; }

  nearColor() { return this.session.mode === 'two' ? BLACK : this.session.color; }

  playerName(color) {
    if (this.session.mode === 'two') return colorName(color);
    if (this.room) return color === this.session.color ? this.remote.you : this.remote.opponent.name;
    return color === this.session.color ? 'あなた' : `CPU ${LEVELS[this.session.level - 1].name}`;
  }

  /** 演出の途中では、終わるまで前の数字を見せておく */
  refresh(shown = this.viewPly == null ? this.game : rewind(this.game, this.viewPly)) {
    this.shown = shown;
    const { black, white } = countDiscs(shown.board);
    const near = this.nearColor();
    for (const [id, c] of [['plate-near', near], ['plate-far', opponent(near)]]) {
      const on = shown.turn === c;
      const status = this.thinking && on ? '考え中' : '手番';
      const mine = c === this.session.color;
      const linked = !this.room || (mine ? this.linked : this.remote.opponent.online);
      $(id).className = `plate${on ? ' on' : ''}${this.room ? ' net' : ''}${linked ? '' : ' off'}`;
      $(id).innerHTML = `<header><span class="name"></span><em>${status}</em></header>
        <div><i class="disc ${discClass(c)}"></i><strong>${c === BLACK ? black : white}</strong><small>持ち石<br>${shown.reserves[c]}個</small></div>`;
      $(id).querySelector('.name').textContent = this.playerName(c); // 相手が付けた名前なので文字として入れる
      if (this.room) $(id).querySelector('.name').title = linked ? '接続中' : '切断中';
    }
    this.refreshMoves(shown.moves.length);
    this.refreshButtons();
  }

  refreshMoves(ply) {
    const key = `${serialize(this.game).moves}|${ply}|${this.viewPly}`;
    if (key === this.movesKey) return;
    this.movesKey = key;
    const upTo = this.viewPly == null ? rewind(this.game, ply) : this.game;
    $('moves').innerHTML = notation(upTo).map((r) => (r.type === 'pass'
      ? `<li class="pass">${colorName(r.color)} パス</li>`
      : `<li class="${r.ply === ply ? 'now' : ''}"><button data-ply="${r.ply}"><span>${r.number}</span><i class="disc ${discClass(r.color)}"></i><b>${r.text}</b></button></li>`)).join('');
    const now = $('moves').querySelector('.now');
    const box = $('moves');
    if (now) box.scrollTop = Math.max(0, now.offsetTop - box.offsetTop - box.clientHeight + now.offsetHeight * 2.2);
  }

  undoTarget() {
    const m = this.game.moves;
    if (this.session.mode === 'two') return m.length ? m.length - 1 : -1;
    for (let i = m.length - 1; i >= 0; i--) if (m[i].color === this.session.color) return i;
    return -1;
  }

  refreshButtons() {
    const n = this.game.moves.length;
    const p = this.viewPly ?? n;
    const viewing = this.viewPly != null;
    const over = !!this.game.result;
    const myTurn = !over && !viewing && this.isHuman(this.game.turn) && !this.locked;
    const set = (k, enabled, on = false) => {
      const b = $('menu').querySelector(`[data-menu="${k}"]`);
      b.disabled = !enabled;
      b.classList.toggle('on', on);
    };
    if (this.room) {
      // ネット対戦では、相手に不公平になる機能と、対局を勝手に変える機能を使えない
      const live = !over && !viewing && this.linked;
      for (const k of ['save', 'resume', 'hint', 'judge']) set(k, false);
      set('new', over && !viewing);
      set('undo', live && this.undoTarget() >= 0 && !this.remote.undo && !this.waitingServer);
      set('resign', live);
    } else {
      set('new', true);
      set('save', true);
      set('undo', !viewing && this.undoTarget() >= 0);
      set('resume', viewing || this.game.result?.reason === 'resign', viewing);
      set('hint', myTurn);
      set('judge', true, this.judgeOn);
      set('resign', !over && !viewing);
    }
    const nav = (k, on) => { document.querySelector(`[data-nav="${k}"]`).disabled = !on; };
    nav('first', p > 0);
    nav('prev', p > 0);
    nav('next', p < n);
    nav('last', p < n);
  }

  // ---------- 保存 ----------

  snapshot() { return { game: serialize(this.game), session: { ...this.session }, savedAt: Date.now() }; }

  autosave() { if (!this.room) saveAuto(this.snapshot()); }

  /** 保存データを検査して読み取る。壊れていれば null */
  static parse(data) {
    try {
      const game = deserialize(data.game);
      const s = data.session ?? {};
      return {
        game,
        session: {
          mode: s.mode === 'two' ? 'two' : 'cpu',
          color: s.color === WHITE ? WHITE : BLACK,
          level: LEVELS.some((l) => l.id === s.level) ? s.level : 1,
        },
        savedAt: Number(data.savedAt) || 0,
      };
    } catch {
      return null;
    }
  }

  static describe(data) {
    const d = GameController.parse(data);
    if (!d) return null;
    const { black, white } = countDiscs(d.game.board);
    const who = d.session.mode === 'two' ? '人間同士（2人で交互）' : `CPU ${LEVELS[d.session.level - 1].name}（あなたは${colorName(d.session.color)}）`;
    const t = new Date(d.savedAt);
    const at = `${t.getMonth() + 1}/${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
    return { title: who, detail: `${d.game.result ? '終局' : `${d.game.moves.length}手目`}　黒${black} 白${white}　${at}` };
  }

  /** 途中まで打った自動保存があれば返す */
  static resumable() {
    const data = loadAuto();
    const d = data && GameController.parse(data);
    return d && d.game.moves.length && !d.game.result ? { ...d, text: GameController.describe(data) } : null;
  }

  // ---------- 対局の開始と進行 ----------

  async open({ game, session }) {
    this.cancel();
    this.game = game;
    this.session = { ...session };
    this.active = true;
    this.judgeOn = false;
    $('judge').hidden = true;
    delete document.body.dataset.ending;
    document.body.dataset.screen = 'game';
    this.stage.setHints([]);
    this.stage.setLegal([]);
    this.stage.setPosition(this.game, this.nearColor());
    this.stage.setLight(1, 900);
    this.locked = true;
    this.movesKey = null;
    this.refresh();
    this.layout();
    this.autosave();
    const run = this.run;
    await this.stage.moveCamera('home', 1700);
    if (run === this.run) this.nextTurn();
  }

  newGame() {
    const { mode, color, level } = this.settings;
    return this.open({ game: createGame(), session: { mode, color, level } });
  }

  /** 進行中の思考や演出を無効にする */
  cancel() {
    this.run++;
    this.thinking = false;
    this.viewPly = null;
    this.skipCount = null;
    $('count').hidden = true;
    this.stage.finishAll();
    closeDialog();
  }

  async nextTurn() {
    const run = this.run;
    const g = this.game;
    this.updateJudge();
    if (g.result) {
      this.locked = true;
      this.refresh();
      return this.finish(false);
    }
    if (this.isHuman(g.turn)) {
      this.locked = false;
      this.stage.setLegal(legalMoves(g));
      this.refresh();
      return undefined;
    }
    this.locked = true;
    if (this.room) {
      this.stage.setLegal([]);
      this.refresh();
      return undefined;
    }
    this.thinking = true;
    this.stage.setLegal([]);
    this.refresh();
    try {
      const [r] = await Promise.all([this.ai.think(g, this.session.level), sleep(650)]);
      if (run !== this.run) return undefined;
      this.thinking = false;
      await this.play(r.square);
    } catch (e) {
      if (run !== this.run) return undefined;
      this.thinking = false;
      console.error(e);
      this.message('CPUの処理で問題が起きました。「待った」か「新規対局」を試してください', 6000);
    }
    return undefined;
  }

  tap(square) {
    if (!this.active || this.locked || this.viewPly != null || dialogOpen() || square < 0) return;
    if (!legalMoves(this.game).includes(square)) return;
    if (this.room) {
      // 打つのはサーバーが認めてから。結果は両方の画面に同時に届く
      if (!this.room.send({ type: 'move', square, ply: this.game.moves.length })) return;
      this.waitingServer = true;
      this.locked = true;
      this.stage.setLegal([]);
      this.refreshButtons();
      return;
    }
    this.play(square);
  }

  async play(square) {
    const run = this.run;
    const { game, events } = playMove(this.game, square);
    this.locked = true;
    this.stage.setLegal([]);
    this.stage.setHints([]);
    this.message('', 0);
    this.game = game;
    this.autosave();
    this.refreshButtons();
    await this.stage.playEvents(events);
    if (run !== this.run) return;
    this.refresh();
    const pass = events.find((e) => e.type === 'pass');
    if (pass) {
      this.message(`${colorName(pass.color)}は打てる場所がないのでパスです`, 2200);
      await sleep(1100);
      if (run !== this.run) return;
    }
    this.nextTurn();
  }

  // ---------- 棋譜の閲覧 ----------

  browse(ply) {
    const n = this.game.moves.length;
    const p = Math.max(0, Math.min(n, ply));
    this.run++; // CPU の思考や演出が続いていたら止める
    this.thinking = false;
    this.locked = true;
    this.stage.setLegal([]);
    this.stage.setHints([]);
    if (p === n) {
      this.viewPly = null;
      this.stage.setPosition(this.game);
      this.message('', 0);
      if (this.game.result) {
        this.refresh();
        this.updateJudge();
      } else this.nextTurn();
      return;
    }
    this.viewPly = p;
    this.stage.setPosition(rewind(this.game, p));
    this.refresh();
    this.updateJudge();
    this.message(`棋譜を表示中：${p}手目 / ${n}手${this.room ? '' : '　「再開」でここから打てます'}`, 0);
  }

  // ---------- メニュー ----------

  async menu_new() {
    if (this.room) { this.showResult(this.run); return; }
    const ok = await newGameDialog(this.settings, () => this.settingsChanged());
    if (ok) this.newGame();
  }

  async menu_save() {
    const act = await saveDialog(loadSlots(), GameController.describe, true);
    const [kind, i] = act.split(':');
    if (kind === 'save') {
      const ok = saveSlot(Number(i), this.snapshot());
      this.message(ok ? `${Number(i) + 1}番に保存しました` : 'この端末には保存できませんでした（閉じると消えます）', 2600);
    } else if (kind === 'load') {
      const d = GameController.parse(loadSlots()[i]);
      if (d) this.open(d);
    }
  }

  menu_undo() {
    if (this.room) { this.room.send({ type: 'undo' }); return; }
    const target = this.undoTarget();
    if (target < 0) return;
    this.cancel();
    this.game = rewind(this.game, target);
    this.afterRewind();
  }

  async menu_resume() {
    if (this.viewPly != null) {
      const left = this.game.moves.length - this.viewPly;
      const ply = this.viewPly;
      if (!await confirmDialog('この局面から再開', `${ply}手目の局面に戻して続けます。そのあとの${left}手は消えます。`, '再開する')) return;
      this.cancel();
      this.game = rewind(this.game, ply);
    } else if (this.game.result?.reason === 'resign') {
      this.cancel();
      this.game = rewind(this.game, this.game.moves.length);
    } else return;
    this.afterRewind();
  }

  afterRewind() {
    this.message('', 0);
    this.stage.setHints([]);
    this.stage.setPosition(this.game);
    this.autosave();
    this.nextTurn();
  }

  async menu_hint() {
    const run = this.run;
    const g = this.game;
    this.message('考えています…', 0);
    const r = await this.ai.analyze(g.board, g.turn, 900);
    if (run !== this.run || g !== this.game || this.viewPly != null) return;
    const best = r.moves[0];
    this.stage.setHints([best.square]);
    const v = g.turn === BLACK ? best.score : -best.score;
    this.message(`おすすめは ${squareName(best.square)}（${r.exact ? '最後まで読んで' : '予想'}：${leadText(Math.round(v * 10) / 10)}）`, 5000);
  }

  menu_judge() {
    this.judgeOn = !this.judgeOn;
    $('judge').hidden = !this.judgeOn;
    this.refreshButtons();
    this.updateJudge();
  }

  async updateJudge() {
    if (!this.judgeOn) return;
    const g = this.viewPly == null ? this.game : rewind(this.game, this.viewPly);
    const key = (this.judgeKey = {});
    const show = (v, exact) => {
      $('judge').querySelector('i').style.width = `${50 + 50 * Math.tanh(v / 14)}%`;
      $('judge').querySelector('output').textContent = leadText(Math.round(v * 10) / 10) + (exact ? '' : ' 予想');
    };
    if (!g.turn) return show(g.result.black - g.result.white, true);
    $('judge').querySelector('output').textContent = '計算中…';
    const r = await this.ai.analyze(g.board, g.turn, 500);
    if (key === this.judgeKey) show(r.black, r.exact);
    return undefined;
  }

  async menu_resign() {
    const who = this.session.mode === 'two' ? this.game.turn : this.session.color;
    const text = this.session.mode === 'two' ? `${colorName(who)}の負けとして対局を終えます。` : '負けを認めて対局を終えます。';
    if (!await confirmDialog('投了しますか？', text, '投了する')) return;
    if (this.game.result) return;
    if (this.room) { this.room.send({ type: 'resign' }); return; }
    this.cancel();
    this.game = resign(this.game, who);
    this.stage.setLegal([]);
    this.stage.setHints([]);
    this.stage.setPosition(this.game);
    this.locked = true;
    this.autosave();
    this.refresh();
    this.finish(true);
  }

  menu_settings() { return settingsDialog(this.settings, (name) => this.settingsChanged(name), true); }

  async menu_exit() {
    if (this.room) {
      const text = this.game.result ? '再戦はできなくなります。' : 'この端末なら「前の部屋に戻る」で続きから打てます。';
      if (!await confirmDialog('部屋を出ますか？', text, '部屋を出る')) {
        if (this.game.result && document.body.dataset.ending != null) this.showResult(this.run);
        return;
      }
      if (this.game.result) saveRoom(null);
      this.room?.leave();
      this.room = null;
    }
    this.cancel();
    this.active = false;
    this.message('', 0);
    this.stage.setLegal([]);
    this.stage.setHints([]);
    this.onExit();
  }

  settingsChanged(name) {
    saveSettings(this.settings);
    this.audio.apply();
    if (name === 'effects' || name === 'high') this.stage.setQuality(this.settings);
    if (name === 'level' && this.active && this.session.mode === 'cpu') {
      this.session.level = this.settings.level;
      this.refresh();
      this.autosave();
    }
  }

  // ---------- 決着 ----------

  async finish(resigned) {
    const run = this.run;
    const g = this.game;
    document.body.dataset.ending = '';
    this.message('', 0);
    this.stage.setLight(1.32, 2600);
    if (resigned) {
      await this.stage.moveCamera('end', 1600);
    } else {
      $('count-b').textContent = '0';
      $('count-w').textContent = '0';
      $('count').hidden = false;
      const skipped = new Promise((r) => { this.skipCount = () => r('skip'); });
      const show = async () => {
        await this.stage.moveCamera('end', 2400);
        if (run !== this.run || !this.skipCount) return;
        await this.stage.countUp(g, (b, w) => {
          if (run !== this.run) return;
          $('count-b').textContent = b;
          $('count-w').textContent = w;
        });
        if (run === this.run) await sleep(900);
      };
      const how = await Promise.race([show(), skipped]);
      this.skipCount = null;
      if (run !== this.run) return;
      if (how === 'skip') {
        this.stage.moveCamera('end', 500);
        this.stage.showCounted(g);
      }
      $('count').hidden = true;
    }
    if (run !== this.run) return;
    this.audio.play('result');
    this.showResult(run);
  }

  async showResult(run) {
    const g = this.game;
    const r = g.result;
    const title = r.winner === 0 ? '引き分け'
      : this.session.mode === 'two' ? `${colorName(r.winner)}の勝ち`
        : r.winner === this.session.color ? 'あなたの勝ち' : this.room ? '相手の勝ち' : 'CPUの勝ち';
    const how = r.reason === 'resign' ? `${colorName(opponent(r.winner))}の投了` : '';
    const labels = g.moves.map((m) => `${colorName(m.color)} ${squareName(m.square)}`);
    const dialog = openDialog(
      `<div class="score"><h2>${title}${how ? `<span class="note">${how}</span>` : ''}</h2>
        <span><i class="disc b"></i><b>${r.black}</b></span><span><i class="disc w"></i><b>${r.white}</b></span></div>
      <div class="graph"></div><p class="note" id="graph-note">形勢を計算しています…</p>
      ${this.room ? '<p id="rematch-note" role="status"></p>' : ''}
      <div class="actions"><button class="btn" data-act="exit">${this.room ? '部屋を出る' : 'タイトルへ'}</button><button class="btn" data-act="board">盤と棋譜を見る</button><button class="btn main" ${this.room ? 'id="rematch"' : 'data-act="again"'}>${this.room ? 'もう一度対戦' : 'もう一度対局'}</button></div>`,
      { locked: true, wide: true },
    );
    if (this.room) {
      $('rematch').addEventListener('click', () => this.room?.send({ type: 'rematch' }));
      this.refreshOnline();
    }
    this.fillGraph(run, g, labels);
    const act = await dialog;
    if (run !== this.run) return;
    this.graphStop = true;
    delete document.body.dataset.ending;
    if (act === 'again') this.open({ game: createGame(), session: this.session });
    else if (act === 'exit') this.menu_exit();
    else {
      this.stage.setLight(1, 900);
      this.stage.setPosition(g);
      this.refresh();
      this.updateJudge();
      this.stage.moveCamera('home', 900);
    }
  }

  async fillGraph(run, g, labels) {
    const values = [0];
    const box = document.querySelector('#modal .graph');
    const total = g.moves.length;
    this.graphStop = false;
    for (let i = 1; i <= total; i++) {
      const s = rewind(g, i);
      if (s.turn) {
        const r = await this.ai.analyze(s.board, s.turn, 45);
        values.push(Math.round(r.black * 10) / 10);
      } else values.push(s.result.black - s.result.white);
      if (run !== this.run || this.graphStop || !box.isConnected) return;
      if (i % 6 === 0 || i === total) drawGraph(box, values, total, labels);
    }
    const note = $('graph-note');
    if (note) note.textContent = 'CPUの読みによる石差の予想です。上が黒、下が白の優勢。';
  }

  // ---------- ネット対戦 ----------

  startOnline(room, state) {
    this.room = room;
    this.linked = true;
    this.round = null;
    this.remote = state;
    const on = (type, fn) => room.addEventListener(type, (e) => { if (this.room === room) fn(e.detail); });
    on('state', (s) => this.receive(s));
    on('error', (e) => { if (!['stale', 'busy'].includes(e.code)) this.message(e.message, 2600); });
    on('link', (ok) => {
      this.linked = ok;
      if (!ok) this.stage.setLegal([]);
      this.refresh(this.shown);
      this.refreshOnline();
    });
    on('closed', async (e) => {
      this.linked = false;
      this.room = null;
      this.cancel();
      this.active = false;
      await openDialog(`<h2>対戦を終わります</h2><p>${e.message}</p><div class="actions"><button class="btn main" data-act="ok">タイトルへ</button></div>`, { locked: true });
      this.menu_exit();
    });
    this.receive(state);
  }

  /** サーバーから届いた状態に画面を合わせる。演出中に届いた分は、終わってからまとめて反映する */
  async receive(state) {
    this.remote = state;
    this.refreshOnline();
    if (this.syncing) return;
    this.syncing = true;
    const room = this.room;
    try {
      while (this.room === room) {
        const s = this.remote;
        const target = deserialize(s.game);
        if (s.round !== this.round) {
          this.round = s.round;
          this.waitingServer = false;
          this.open({ game: target, session: { mode: 'online', color: s.color, level: 1 } });
          this.refreshOnline();
          continue;
        }
        const have = this.game.moves.map((m) => m.square);
        const want = target.moves.map((m) => m.square);
        const extends_ = have.length <= want.length && have.every((q, i) => q === want[i]);
        if (extends_ && want.length === have.length) {
          if (target.result && !this.game.result) this.endOnline(target);
          else if (this.waitingServer) { // 手が認められなかった
            this.waitingServer = false;
            this.nextTurn();
          }
          break;
        }
        this.waitingServer = false;
        if (extends_ && want.length - have.length <= 2) {
          this.run++;
          if (this.viewPly != null) {
            this.viewPly = null;
            this.stage.setPosition(this.game);
          }
          await this.play(want[have.length]);
        } else { // 待った、または離れていた間に進んだ分
          this.cancel();
          this.game = target;
          this.message(want.length < have.length ? '待ったで局面を戻しました' : '', 2200);
          this.stage.setHints([]);
          this.stage.setPosition(target);
          if (target.result?.reason === 'resign') this.endOnline(target);
          else this.nextTurn();
        }
      }
    } finally {
      this.syncing = false;
    }
    if (this.room === room && this.remote !== state) this.receive(this.remote);
  }

  endOnline(target) {
    this.cancel();
    this.game = target;
    this.locked = true;
    this.stage.setLegal([]);
    this.stage.setPosition(target);
    this.refresh();
    this.finish(true);
  }

  /** 接続・待った・再戦の様子を表示に反映する */
  refreshOnline() {
    if (!this.room || !this.shown) return;
    const s = this.remote;
    const opp = s.opponent;
    // 接続の様子が変わったときだけ、長く残る知らせを出し直す
    const notice = !this.linked ? '接続が切れました。つなぎ直しています…'
      : opp.left ? '相手が部屋を出ました。戻ってくれば続きから打てます'
        : !opp.online ? '相手の接続が切れています。戻るのを待っています…'
          : s.undo === 'you' ? '待ったの返事を待っています…' : '';
    if (notice !== this.notice) {
      const had = this.notice;
      this.notice = notice;
      if (notice || had) this.message(notice, 0);
    }
    this.refresh(this.shown);
    if (this.linked && !this.locked && this.viewPly == null) this.stage.setLegal(legalMoves(this.game));

    if (s.undo === 'opponent' && !this.asking) this.askUndo();
    else if (s.undo !== 'opponent' && this.asking) {
      this.asking = false;
      closeDialog('stale');
    }
    const note = $('rematch-note');
    if (note) {
      note.textContent = opp.left ? '相手は部屋を出ました。' : !opp.online ? '相手の接続が切れています。'
        : s.rematch.opponent ? '相手がもう一度の対戦を希望しています。' : s.rematch.you ? '相手の返事を待っています…' : '';
      $('rematch').disabled = s.rematch.you || opp.left || !this.linked;
    }
  }

  async askUndo() {
    this.asking = true;
    const v = await openDialog(`<h2>待ったを認めますか？</h2><p>相手が、直前の自分の手を打ち直したいと言っています。</p>
      <div class="actions"><button class="btn" data-act="no">認めない</button><button class="btn main" data-act="ok">認める</button></div>`, { locked: true });
    this.asking = false;
    if (v === 'ok' || v === 'no') this.room?.send({ type: 'undo-reply', ok: v === 'ok' });
  }
}
