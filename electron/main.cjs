// Windows版（Electron）。Web版と同じ dist をそのまま読み込む。通信するのはネット対戦と更新の確認だけ
const { app, BrowserWindow, Menu, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startUpdater } = require('./updater.cjs');

const ROOT = path.join(__dirname, '..', 'dist');

// file:// では Worker や fetch が制限されるため、アプリ専用の app:// で配信する
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 900, minHeight: 540, backgroundColor: '#070403', title: 'リバーシ3D',
    icon: path.join(__dirname, 'icon.png'), show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.loadURL('app://game/index.html');
  return win;
}

app.whenReady().then(async () => {
  protocol.handle('app', (request) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(request.url).pathname)));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === 'clipboard-sanitized-write')); // 招待リンクのコピーだけ許す
  Menu.setApplicationMenu(null);
  const win = createWindow();
  if (!process.argv.includes('--smoke-test')) startUpdater(win);

  // 自動ビルドでの動作確認：起動して対局できる状態になったら終了する
  if (process.argv.includes('--smoke-test')) {
    const timer = setTimeout(() => { console.error('smoke test: timeout'); app.exit(1); }, 90000);
    const check = async () => {
      const r = await win.webContents.executeJavaScript(`(async () => {
        if (!window.othello) return null;
        const m = await othello.ai.think(othello.game, 5);
        return { square: m.square, download: !document.getElementById('download').hidden };
      })()`).catch(() => null);
      if (!r) return setTimeout(check, 1000);
      clearTimeout(timer);
      console.log('smoke test:', JSON.stringify({ version: app.getVersion(), ...r }));
      return app.exit(Number.isInteger(r.square) && !r.download ? 0 : 1);
    };
    check();
  }
});
app.on('window-all-closed', () => app.quit());
