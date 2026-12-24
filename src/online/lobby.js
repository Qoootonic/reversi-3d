/** ネット対戦の入口：部屋を作る・入る・待つ画面 */
import { closeDialog, openDialog, seg } from '../ui/dialogs.js';
import { loadRoom, saveRoom, saveSettings } from '../store.js';
import { RoomClient, createRoom, inviteLink } from './room-client.js';

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nameRow = (name) => `<fieldset><legend>ニックネーム</legend><input class="text" name="nick" maxlength="12" autocomplete="off" placeholder="なくてもかまいません" value="${escape(name)}"></fieldset>`;
const alertDialog = (title, text) => openDialog(`<h2>${title}</h2><p>${escape(text)}</p><div class="actions"><button class="btn main" data-act="ok">閉じる</button></div>`);

export class Lobby {
  constructor(game, settings) {
    this.game = game;
    this.settings = settings;
  }

  /** 入力を覚えておく（窓を閉じると入力欄も消えるため） */
  form(root, form) {
    root.addEventListener('input', (e) => { form[e.target.name] = e.target.value; });
  }

  remember(form) {
    this.settings.nickname = (form.nick ?? '').trim().slice(0, 12);
    saveSettings(this.settings);
  }

  async open() {
    const form = { nick: this.settings.nickname, pref: 'black', code: '' };
    const last = loadRoom();
    const act = await openDialog(`<h2>ネット対戦</h2>${nameRow(form.nick)}
      ${seg('pref', '自分の色', [['black', '黒（先手）'], ['white', '白'], ['random', 'ランダム']], form.pref)}
      <div class="actions"><button class="btn main" data-act="create">部屋を作る</button></div>
      <fieldset class="line"><legend>部屋に入る</legend><div class="join"><input class="text code" name="code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="部屋コード" aria-label="部屋コード"><button class="btn" data-act="join">入る</button></div></fieldset>
      <div class="actions">${last ? `<button class="btn" data-act="back">前の部屋（${escape(last.code)}）に戻る</button>` : ''}<button class="btn" data-act="cancel">閉じる</button></div>`,
    { setup: (r) => this.form(r, form) });
    if (act === 'cancel') return;
    this.remember(form);
    if (act === 'back') this.enter(last.code, last.token);
    else if (act === 'join') this.joinCode(form.code);
    else if (act === 'create') {
      try {
        const { code, token } = await createRoom(form.nick, form.pref);
        saveRoom({ code, token });
        this.enter(code, token);
      } catch (e) {
        await alertDialog('部屋を作れませんでした', e instanceof TypeError ? '通信できませんでした。接続を確かめてください。' : e.message);
      }
    }
  }

  joinCode(text) {
    const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) return alertDialog('部屋に入れません', '部屋コードは5文字です。もう一度確かめてください。');
    const last = loadRoom();
    return this.enter(code, last?.code === code ? last.token : undefined);
  }

  /** 招待リンクから開いたとき */
  async invited(code) {
    const last = loadRoom();
    if (last?.code === code) return this.enter(code, last.token);
    const form = { nick: this.settings.nickname };
    const act = await openDialog(`<h2>対戦に招待されています</h2><p>部屋コード <b class="room-code small">${escape(code)}</b></p>${nameRow(form.nick)}
      <div class="actions"><button class="btn" data-act="cancel">やめる</button><button class="btn main" data-act="ok">部屋に入る</button></div>`,
    { setup: (r) => this.form(r, form) });
    if (act !== 'ok') return undefined;
    this.remember(form);
    return this.enter(code);
  }

  enter(code, token) {
    const room = new RoomClient({ code, token, name: this.settings.nickname });
    let started = false;
    let waiting = false;
    const cancelled = (v) => {
      if (v !== 'cancel' || started) return;
      room.leave();
      saveRoom(null);
    };
    openDialog(`<h2>部屋につないでいます…</h2><div class="actions"><button class="btn" data-act="cancel">やめる</button></div>`, { locked: true }).then((v) => {
      if (v === 'cancel' && !started && !waiting) room.stop();
    });
    room.addEventListener('welcome', ({ detail }) => saveRoom({ code: detail.code, token: detail.token }));
    room.addEventListener('state', ({ detail }) => {
      if (started) return;
      if (detail.opponent) {
        started = true;
        closeDialog('joined');
        this.game.startOnline(room, detail);
      } else if (!waiting) {
        waiting = true;
        this.waitDialog(code).then(cancelled);
      }
    });
    room.addEventListener('closed', ({ detail }) => {
      if (detail.code !== 'replaced') saveRoom(null);
      if (started) return;
      started = true;
      closeDialog('closed');
      alertDialog('部屋に入れません', detail.message);
    });
  }

  waitDialog(code) {
    const link = inviteLink(code);
    return openDialog(`<h2>相手を待っています</h2>
      <p>部屋コードを伝えるか、招待リンクを送ってください。</p><p class="room-code">${escape(code)}</p>
      <input class="text" readonly value="${escape(link)}" aria-label="招待リンク">
      <div class="actions"><button class="btn" data-act="cancel">やめる</button><button class="btn main" id="invite">${navigator.share ? '招待リンクを送る' : '招待リンクをコピー'}</button></div>`,
    {
      locked: true,
      setup: (root) => {
        const input = root.querySelector('input');
        input.addEventListener('focus', () => input.select());
        root.querySelector('#invite').addEventListener('click', async (e) => {
          const b = e.currentTarget;
          try {
            if (navigator.share) await navigator.share({ title: 'リバーシ3D', text: `リバーシで対戦しましょう（部屋コード ${code}）`, url: link });
            else {
              await navigator.clipboard.writeText(link);
              b.textContent = 'コピーしました';
            }
          } catch (error) {
            if (error?.name !== 'AbortError') input.focus();
          }
        });
      },
    });
  }
}
