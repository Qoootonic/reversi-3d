// 自動更新。GitHub のリリースに新しい版があれば裏でダウンロードし、アプリを閉じたときに入れ替える。
// 通信できないときや失敗したときは何も出さず、次の起動でまた確かめる。
const { app, ipcMain } = require('electron');

const FIRST_CHECK = 4000; // 起動を遅らせないよう、少し待ってから
const INTERVAL = 6 * 3600 * 1000;

exports.startUpdater = (win) => {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  const log = (...a) => console.log('update:', ...a);
  autoUpdater.logger = { info: log, warn: log, error: log, debug() {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  let ready = null;
  autoUpdater.on('update-downloaded', ({ version }) => {
    ready = version;
    log('ready', version);
    if (!win.isDestroyed()) win.webContents.send('update-ready', version);
    if (process.argv.includes('--update-test')) app.quit(); // 自動ビルドでの確認用：閉じたら入れ替わるか
  });
  autoUpdater.on('error', (e) => log('failed', e?.message));
  ipcMain.on('update-install', (event) => {
    if (ready && event.senderFrame?.url.startsWith('app://game/')) autoUpdater.quitAndInstall(true, true);
  });

  const check = () => { if (!ready) autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, FIRST_CHECK);
  setInterval(check, INTERVAL);
};
