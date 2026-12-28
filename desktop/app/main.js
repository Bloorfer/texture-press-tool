const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
if (!app.requestSingleInstanceLock()) app.quit();
app.commandLine.appendSwitch("disable-component-update"); app.commandLine.appendSwitch("disable-background-networking");
let win;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  Menu.setApplicationMenu(process.platform === 'darwin' ? undefined : null);
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 420, minHeight: 560, title: 'Texture Press', backgroundColor: '#e6e3ea', icon: path.join(__dirname, 'icon.png'), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  // the app needs nothing from the internet, so nothing is allowed out
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|blob|data|devtools):/.test(d.url) }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.session.on('will-download', (_, item) => { const n = item.getFilename(), ext = path.extname(n).slice(1); item.setSaveDialogOptions({ title: 'Save model', defaultPath: path.join(app.getPath('downloads'), n), filters: [{ name: ext.toUpperCase() + ' file', extensions: [ext] }] });
    if (process.env.TP_TEST_SAVE) item.setSavePath(path.join(process.env.TP_TEST_SAVE, n));
    item.once('done', (_e, state) => { if (state === 'interrupted') dialog.showErrorBox('Model not saved', 'The file could not be written. Check that the folder is writable and has free space.'); }); });
  win.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
