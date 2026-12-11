const { app, BrowserWindow, ipcMain, nativeTheme, nativeImage, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const sys = require('./system');

let win;
let updater = null;

// Uma janela só: abrir de novo traz a existente pra frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

app.setAppUserModelId('app.leve.otimizador');

function createWindow() {
  nativeTheme.themeSource = 'light'; // o visual do Leve é claro
  win = new BrowserWindow({
    width: 1080,
    height: 700,
    minWidth: 860,
    minHeight: 560,
    show: false,
    titleBarStyle: 'hidden',          // tira a barra do Windows; os botões estilo Mac ficam no app
    backgroundMaterial: 'acrylic',    // vidro translúcido do Windows 11
    backgroundColor: '#00000000',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Só para testes de desenvolvimento: LEVE_SHOT=arquivo.png tira um print e fecha.
  if (!app.isPackaged && process.env.LEVE_SHOT) {
    win.webContents.once('did-finish-load', async () => {
      const page = process.env.LEVE_PAGE || 'overview';
      await win.webContents.executeJavaScript(`go(${JSON.stringify(page)})`);
      if (process.env.LEVE_SCROLL) setTimeout(() => win.webContents.executeJavaScript(`document.getElementById('scroller').scrollTop = ${Number(process.env.LEVE_SCROLL)}`), 3500);
      setTimeout(async () => { fs.writeFileSync(process.env.LEVE_SHOT, (await win.capturePage()).toPNG()); app.quit(); }, 5000);
    });
  }
  win.on('maximize', () => send('window:state', { maximized: true }));
  win.on('unmaximize', () => send('window:state', { maximized: false }));
  // Links externos abrem no navegador, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// ---------- Ícones dos programas ----------
const iconCache = new Map();
async function iconFor(file) {
  if (!file) return null;
  const key = file.toLowerCase();
  if (iconCache.has(key)) return iconCache.get(key);
  let url = null;
  try {
    if (fs.existsSync(file)) {
      // Arquivos de imagem/ícone: usa a própria imagem. Executáveis: ícone embutido.
      const img = /\.(ico|png|jpe?g)$/i.test(file)
        ? nativeImage.createFromPath(file).resize({ width: 64, height: 64, quality: 'best' })
        : await app.getFileIcon(file, { size: 'large' });
      if (!img.isEmpty()) url = img.toDataURL();
    }
  } catch { /* sem ícone */ }
  iconCache.set(key, url);
  return url;
}

// ---------- Uso de CPU ----------
let lastCpu = os.cpus();
function cpuPercent() {
  const now = os.cpus();
  let idle = 0;
  let total = 0;
  now.forEach((c, i) => {
    const p = lastCpu[i] ? lastCpu[i].times : { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 };
    const t = c.times;
    idle += t.idle - p.idle;
    total += (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.idle - p.idle) + (t.irq - p.irq);
  });
  lastCpu = now;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

// ---------- IPC ----------
const safe = (fn) => async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
};

ipcMain.handle('stats', safe(async () => ({
  cpu: cpuPercent(),
  totalMem: os.totalmem(),
  freeMem: os.freemem(),
  cpuName: (os.cpus()[0] || {}).model?.trim() || '',
  uptime: os.uptime()
})));

ipcMain.handle('apps:list', safe(() => sys.listApps(process.pid)));
ipcMain.handle('apps:close', safe((pids) => sys.closeApp(pids)));
ipcMain.handle('apps:closeAdmin', safe((pids) => sys.closeAppElevated(pids)));
ipcMain.handle('startup:list', safe(() => sys.listStartup()));
ipcMain.handle('startup:set', safe((item, enable) => sys.setStartup(item, enable)));
ipcMain.handle('startup:add', safe(async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Escolha o programa que vai abrir junto com o Windows',
    defaultPath: process.env.ProgramFiles || 'C:\\Program Files',
    filters: [{ name: 'Programas', extensions: ['exe'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  return sys.addStartup(r.filePaths[0]);
}));
ipcMain.handle('startup:remove', safe((item) => sys.removeStartup(item)));
ipcMain.handle('app:relaunchAdmin', safe(async () => {
  if (sys.isAdmin()) return true;
  app.releaseSingleInstanceLock();
  const ok = await sys.startElevated(process.execPath, process.argv.slice(1), process.cwd());
  if (ok) { app.quit(); return true; }
  app.requestSingleInstanceLock();
  throw new Error('Permissão de administrador negada.');
}));
ipcMain.handle('programs:list', safe(() => sys.listPrograms()));
ipcMain.handle('programs:uninstall', safe((id) => sys.uninstallProgram(id)));
ipcMain.handle('icon', safe((file) => iconFor(file)));
ipcMain.handle('app:info', safe(() => ({ version: app.getVersion(), packaged: app.isPackaged, admin: sys.isAdmin() })));

ipcMain.on('window:minimize', () => win?.minimize());
ipcMain.on('window:maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
ipcMain.on('window:close', () => win?.close());

nativeTheme.on('updated', () => send('theme', { dark: nativeTheme.shouldUseDarkColors }));

// ---------- Atualização automática ----------
// Funciona no app instalado: procura versão nova no GitHub Releases ao abrir e a cada 2 horas,
// baixa em segundo plano e avisa quando estiver pronta.
function setupUpdater() {
  if (!app.isPackaged) { send('update', { state: 'dev' }); return; }
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => send('update', { state: 'checking' }));
  updater.on('update-available', (i) => send('update', { state: 'available', version: i.version }));
  updater.on('update-not-available', () => send('update', { state: 'latest' }));
  updater.on('download-progress', (p) => send('update', { state: 'downloading', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => send('update', { state: 'ready', version: i.version }));
  updater.on('error', () => send('update', { state: 'error' }));
  const check = () => updater.checkForUpdates().catch(() => send('update', { state: 'error' }));
  setTimeout(check, 4000);
  setInterval(check, 2 * 60 * 60 * 1000);
}

ipcMain.handle('update:check', safe(async () => {
  if (!updater) { send('update', { state: 'dev' }); return false; }
  await updater.checkForUpdates();
  return true;
}));
ipcMain.on('update:install', () => { if (updater) updater.quitAndInstall(false, true); });

app.whenReady().then(async () => {
  sys.setDataDir(app.getPath('userData'));
  await sys.detectAdmin().catch(() => false);
  createWindow();
  win.webContents.once('did-finish-load', setupUpdater);
});

app.on('window-all-closed', () => app.quit());
