import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import './ui/style.css';
import { AI } from './ai/client.js';
import { Audio } from './audio/audio.js';
import { BLACK, parseSquare, replay } from './core/rules.js';
import { GameController } from './game.js';
import { Stage } from './scene/stage.js';
import { Lobby } from './online/lobby.js';
import { codeFromHash, onlineAvailable } from './online/room-client.js';
import { loadSettings } from './store.js';
import { newGameDialog, settingsDialog } from './ui/dialogs.js';

const $ = (id) => document.getElementById(id);
const isElectron = /Electron/i.test(navigator.userAgent);

// タイトル画面に並べておく局面
const TITLE_MOVES = 'f5d6c3d3c4f4c5b3c2e3d2c6b4a3f3c1b5a4e7e1a6b6a7e2c7c8d8';

async function main() {
  const settings = loadSettings();
  const online = onlineAvailable(); // 読み込みと並行して確かめておく
  // 盤の座標は画像として描くので、先に書体を読み込む
  await Promise.all([document.fonts.load('600 70px Cinzel'), document.fonts.load('600 90px "Cormorant Garamond"')]).catch(() => {});
  const stage = await Stage.create($('stage'));
  stage.setQuality(settings);
  const audio = new Audio(settings);
  const game = new GameController({ stage, ai: new AI(), audio, settings });

  const showTitle = (ms) => {
    document.body.dataset.screen = 'title';
    delete document.body.dataset.ending;
    const r = GameController.resumable();
    $('t-resume').hidden = !r;
    if (r) $('t-resume').querySelector('small').textContent = `${r.text.title}　${r.game.moves.length}手目`;
    $('t-start').querySelector('b').textContent = r ? '新規対局' : 'スタート';
    stage.setPosition(replay(TITLE_MOVES.match(/../g).map(parseSquare)), BLACK);
    stage.setMarker(-1);
    stage.setLight(0.62, ms);
    stage.moveCamera('title', ms);
  };
  game.onExit = () => showTitle(1600);
  const lobby = new Lobby(game, settings);
  const checkInvite = () => {
    const code = codeFromHash();
    if (!code || game.active) return;
    history.replaceState(null, '', location.pathname + location.search);
    lobby.invited(code);
  };

  // 音はブラウザの決まりで、最初の操作のあとからしか鳴らせない
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true });
  addEventListener('click', (e) => { if (e.target.closest('button')) audio.play('button'); }, { capture: true });

  $('t-start').addEventListener('click', async () => {
    if (await newGameDialog(settings, () => game.settingsChanged())) game.newGame();
  });
  $('t-resume').addEventListener('click', () => {
    const r = GameController.resumable();
    if (r) game.open(r);
  });
  $('t-settings').addEventListener('click', () => settingsDialog(settings, (name) => game.settingsChanged(name), false));
  $('t-online').addEventListener('click', () => lobby.open());
  $('rotate').querySelector('button').addEventListener('click', () => $('rotate').classList.add('off'));
  $('download').hidden = isElectron;
  window.desktop?.onUpdateReady((version) => {
    $('update').textContent = `新しい版（v${version}）に更新：再起動`;
    $('update').title = '押さなくても、アプリを閉じると自動で新しくなります';
    $('update').hidden = false;
  });
  $('update').addEventListener('click', () => {
    $('update').disabled = true;
    $('update').textContent = '更新しています…';
    window.desktop.installUpdate();
  });
  $('t-quit').hidden = !isElectron;
  $('t-quit').addEventListener('click', () => window.close());

  // iPhone は回転した直後に古い寸法を返すことがあるので、落ち着いてから測り直す
  const remeasure = () => { scrollTo(0, 0); dispatchEvent(new Event('resize')); };
  addEventListener('orientationchange', () => { for (const ms of [100, 400, 900]) setTimeout(remeasure, ms); });
  new ResizeObserver(remeasure).observe(document.body);

  window.stage = stage;
  window.othello = game;
  showTitle(0);
  stage.start();
  if (await online) {
    $('t-online').hidden = false;
    checkInvite();
    addEventListener('hashchange', checkInvite);
  }
}

main().catch((e) => {
  console.error(e);
  document.querySelector('#loading p').textContent = '3D画面を表示できませんでした。ブラウザを最新版にするか、別のブラウザでお試しください。';
});
