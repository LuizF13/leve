const { app, BrowserWindow, ipcMain, nativeTheme, nativeImage, shell, dialog, Notification, Tray, Menu, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const sys = require('./system');
const store = require('./store');

let win;
let updater = null;
let pendingWave = null;
const AUTOSTART = process.argv.includes('--autostart');

// Arquivos .wave: dois cliques abrem o Leve na página do app.
function waveFromArgs(argv) {
  const p = argv.find((a) => /\.wave$/i.test(a));
  return p ? store.readWave(p) : null;
}
// Se o app do .wave já está instalado, o Leve abre ele direto; se não, mostra a página para instalar.
async function openWave(id) {
  if (!id) return;
  try {
    const r = await launchCatalogApp(id);
    if (r.name) { send('toast', `Abrindo ${r.name}…`); return; }
  } catch { /* não instalado: mostra a página */ }
  if (win && !win.webContents.isLoading()) send('open-app', id); else pendingWave = id;
}

// Só em testes de desenvolvimento: pasta de dados separada, para não mexer nas preferências reais
// e poder rodar junto com o Leve instalado. Precisa vir antes da trava de "uma janela só".
if (!app.isPackaged && process.env.LEVE_USERDATA) app.setPath('userData', process.env.LEVE_USERDATA);

// Uma janela só: abrir de novo traz a existente pra frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    showWindow();
    openWave(waveFromArgs(argv));
  });
}

app.setAppUserModelId('app.leve.otimizador');
// Leve: o Electron deixa uma "página reserva" pronta à toa (~100 MB). O Leve não precisa.
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');

function createWindow() {
  // Tema escolhido nas Configurações (claro, escuro ou do sistema); também deixa o vidro da janela na cor certa.
  nativeTheme.themeSource = store.getPrefs().theme === 'neon' ? 'dark' : ['light', 'dark', 'system'].includes(store.getPrefs().theme) ? store.getPrefs().theme : 'light';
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
  // Mostra já com a tela de carregamento; ao iniciar com o Windows, fica minimizado.
  win.once('ready-to-show', () => {
    // Testes de desenvolvimento: abre fora da tela e sem foco, para não atrapalhar quem está usando o PC.
    if (!app.isPackaged && process.env.LEVE_SHOT) { win.setPosition(-4000, 0); win.setFocusable(false); win.showInactive(); return; }
    // Só a primeira janela, quando o Leve abre junto com o Windows, fica minimizada.
    if (AUTOSTART && !createdOnce) { win.showInactive(); win.minimize(); } else { win.show(); }
    createdOnce = true;
  });
  win.webContents.once('did-finish-load', () => {
    if (pendingWave) { send('open-app', pendingWave); pendingWave = null; }
    if (lastUpdate) send('update', lastUpdate); // janela recriada: mostra o estado da atualização
  });
  // Só para testes de desenvolvimento: LEVE_SHOT=arquivo.png tira um print e fecha.
  if (!app.isPackaged && process.env.LEVE_SHOT) {
    win.webContents.on('console-message', (e, level, message, line, source) => fs.appendFileSync(`${process.env.LEVE_SHOT}.log`, `[janela] ${e.level ?? level} ${e.message ?? message} (${e.sourceId ?? source}:${e.lineNumber ?? line})\n`));
    win.webContents.once('did-finish-load', async () => {
      const page = process.env.LEVE_PAGE || '';
      const wait = Number(process.env.LEVE_WAIT || 5000);
      const js = page.startsWith('detail:') ? `openDetail(${JSON.stringify(page.slice(7))}, 'home')` : page ? `go(${JSON.stringify(page)})` : '0';
      setTimeout(() => win.webContents.executeJavaScript(js), 2000);
      if (process.env.LEVE_DEBUG) setTimeout(async () => fs.appendFileSync(`${process.env.LEVE_SHOT}.log`, String(await win.webContents.executeJavaScript(process.env.LEVE_DEBUG).catch((e) => 'ERRO ' + e.message)) + '\n'), wait - 300);
      if (process.env.LEVE_SCROLL) setTimeout(() => win.webContents.executeJavaScript(`document.getElementById('scroller').scrollTop = ${Number(process.env.LEVE_SCROLL)}`), wait - 800);
      setTimeout(async () => { fs.writeFileSync(process.env.LEVE_SHOT, (await win.capturePage()).toPNG()); quitting = true; app.quit(); }, wait);
    });
  }
  // Com "continuar em segundo plano" ligado, fechar só esconde a janela.
  win.on('close', (e) => {
    if (!quitting && store.getPrefs().tray) { e.preventDefault(); win.hide(); scheduleUnload(); }
  });
  win.on('show', () => clearTimeout(unloadTimer));
  win.on('maximize', () => send('window:state', { maximized: true }));
  win.on('unmaximize', () => send('window:state', { maximized: false }));
  // Links externos abrem no navegador, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// Leve: escondido perto do relógio por 1 minuto, a janela é desmontada e a memória dela volta para o
// Windows. Ao abrir de novo, ela é recriada (leva um instante, com a tela de carregamento).
let unloadTimer = null;
let createdOnce = false;
let lastUpdate = null;
function scheduleUnload() {
  clearTimeout(unloadTimer);
  unloadTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || win.isVisible() || quitting) return;
    win.destroy();
    win = null;
  }, 60 * 1000);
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
    title: L.t('Escolha o programa que vai abrir junto com o Windows'),
    defaultPath: process.env.ProgramFiles || 'C:\\Program Files',
    filters: [{ name: L.t('Programas'), extensions: ['exe'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  return sys.addStartup(r.filePaths[0]);
}));
ipcMain.handle('startup:remove', safe((item) => sys.removeStartup(item)));
// ---------- Loja ----------
ipcMain.handle('store:catalog', safe((mode) => store.getCatalog(mode === 'fast' ? 'fast' : 'online')));
ipcMain.handle('store:prefs', safe(() => store.getPrefs()));
ipcMain.handle('store:setPrefs', safe((patch) => {
  const clean = {};
  if (Array.isArray(patch.interests)) clean.interests = patch.interests.map(String).slice(0, 10);
  for (const k of ['onboarded', 'notify', 'tray']) if (typeof patch[k] === 'boolean') clean[k] = patch[k];
  if (patch.windowStyle === 'mac' || patch.windowStyle === 'windows') clean.windowStyle = patch.windowStyle;
  if (['light', 'dark', 'system', 'neon'].includes(patch.theme)) { clean.theme = patch.theme; nativeTheme.themeSource = patch.theme === 'neon' ? 'dark' : patch.theme; }
  if (['leve', 'random', 'theme'].includes(patch.loaderColor)) clean.loaderColor = patch.loaderColor;
  if (['auto', 'off'].includes(patch.season)) clean.season = patch.season;
  if (['auto', 'pt-BR', 'en', 'es', 'fr', 'de', 'it'].includes(patch.lang)) clean.lang = patch.lang;
  const prefs = store.setPrefs(clean);
  if (clean.lang) { L.set(prefs.lang); if (tray) { tray.destroy(); tray = null; } } // menu da bandeja no idioma novo
  applyTray(prefs.tray);
  return prefs;
}));

// ---------- Avisos e notificações ----------
function notify(title, body, onClick) {
  // Cópias de teste nunca mostram notificação (o Windows poderia criar atalhos de teste no menu Iniciar).
  if (!app.isPackaged) return;
  if (!store.getPrefs().notify || !Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, '..', 'build', 'icon.png'), silent: false });
  n.on('click', () => { showWindow(); if (onClick) onClick(); });
  n.show();
}
async function pollNotices() {
  const { items } = await store.getNotices();
  const notified = store.getNotified();
  const fresh = items.filter((a) => !notified.includes(a.id));
  // Na primeira vez, só guarda os avisos antigos sem notificar.
  if (notified.length || store.getPrefs().onboarded) fresh.slice(0, 3).forEach((a) => notify(a.title, a.text, () => send('open-page', 'notices')));
  store.addNotified(fresh.map((a) => a.id));
  send('notices', items);
}
ipcMain.handle('notices:list', safe(async () => (await store.getNotices()).items));
ipcMain.handle('notices:read', safe((ids) => { store.markNoticesRead(asList(ids)); return true; }));
const asList = (x) => (Array.isArray(x) ? x.map(String) : []);

// ---------- Segundo plano (perto do relógio) ----------
let tray = null;
let quitting = false;
function showWindow() {
  if (!win || win.isDestroyed()) { createWindow(); return; } // estava desmontada: monta de novo
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function applyTray(enabled) {
  if (enabled && !tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 16, height: 16 }));
    tray.setToolTip('Leve');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: L.t('Abrir o Leve'), click: showWindow },
      { label: L.t('Avisos'), click: () => { showWindow(); send('open-page', 'notices'); } },
      { type: 'separator' },
      { label: L.t('Sair'), click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', showWindow);
  } else if (!enabled && tray) {
    tray.destroy();
    tray = null;
  }
}
app.on('before-quit', () => { quitting = true; });
ipcMain.handle('store:saved', safe(() => store.getSaved()));
ipcMain.handle('store:toggleSaved', safe((id) => store.toggleSaved(String(id))));
// Instalados: nomes dos programas do Windows + apps do menu Iniciar (cobre os da Microsoft Store).
ipcMain.handle('store:installed', safe(async () => {
  const [progs, starts] = await Promise.all([sys.listPrograms(), sys.listStartApps()]);
  return [...progs.map((p) => p.name), ...starts.map((s) => s.name), ...store.installedByPath(store.lastApps())];
}));
ipcMain.handle('store:runCommand', safe((id, index) => {
  const entry = store.findApp(String(id)); // o comando vem do catálogo baixado, nunca da tela
  if (!entry) throw new Error('App não encontrado na loja.');
  return store.runCommandStep(entry, Number(index) || 0);
}));

// Acha o app no menu Iniciar pelo nome que a loja usa para detectar a instalação.
async function findStartApp(entry) {
  let re;
  try { re = new RegExp(entry.launchName || entry.detect || `^${entry.name}`, 'i'); } catch { return null; }
  const list = await sys.listStartApps();
  return list.find((s) => re.test(s.name)) || null;
}
async function launchCatalogApp(id) {
  if (!store.findApp(id)) await store.getCatalog('fast');
  const entry = store.findApp(String(id));
  if (!entry) throw new Error('App não encontrado na loja.');
  if (entry.id === 'leve') { showWindow(); return { self: true }; }
  const sa = await findStartApp(entry);
  if (!sa) throw new Error(`Não achei o ${entry.name} instalado. Instale pela loja primeiro.`);
  await sys.launchStartApp(sa.appId);
  return { name: entry.name };
}
ipcMain.handle('store:launch', safe((id) => launchCatalogApp(id)));

// ---------- Personalizar: cursor do mouse e papel de parede ----------
// Antes da primeira troca, guarda o que o usuário tinha, para "Voltar ao que eu tinha antes".
const persoFile = () => path.join(app.getPath('userData'), 'personalizacao.json');
const readPerso = () => { try { return JSON.parse(fs.readFileSync(persoFile(), 'utf8')); } catch { return {}; } };
const writePerso = (p) => { try { fs.writeFileSync(persoFile(), JSON.stringify(p, null, 2)); } catch { /* sem espaço */ } };
ipcMain.handle('perso:state', safe(async () => {
  const [cur, wall] = await Promise.all([sys.listCursorSchemes(), sys.getWallpaper()]);
  // Foto da seta de cada estilo (o próprio arquivo .cur do Windows), para mostrar na tela.
  const toData = (f) => { try { return f && /\.(cur|ani)$/i.test(f) && fs.existsSync(f) ? 'data:image/x-icon;base64,' + fs.readFileSync(f).toString('base64') : null; } catch { return null; } };
  for (const sc of cur.schemes) sc.preview = toData(sc.arrow);
  const p = readPerso();
  return { cursor: cur, wallpaper: wall, appliedWallpaper: p.appliedWallpaper || null, hasCursorBackup: !!p.cursorBackup, hasWallpaperBackup: !!p.wallpaperBackup };
}));
ipcMain.handle('perso:applyCursor', safe(async (key) => {
  const p = readPerso();
  if (!p.cursorBackup) { p.cursorBackup = await sys.readCursorState(); writePerso(p); }
  await sys.applyCursorScheme(String(key));
  return true;
}));
ipcMain.handle('perso:restoreCursor', safe(async () => {
  const p = readPerso();
  if (!p.cursorBackup) throw new Error('Não há cursor anterior guardado.');
  await sys.writeCursorState(p.cursorBackup);
  delete p.cursorBackup; writePerso(p);
  return true;
}));
async function useWallpaper(file, applied) {
  const p = readPerso();
  if (!p.wallpaperBackup) {
    // Guarda uma CÓPIA da imagem que está na tela (o Windows mantém uma em TranscodedWallpaper), não só o
    // endereço: o arquivo original pode já ter sido apagado ou mudado de lugar.
    const shown = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
    const dir = path.join(app.getPath('userData'), 'papeis-de-parede');
    fs.mkdirSync(dir, { recursive: true });
    let backup = (await sys.getWallpaper()) || '';
    try { if (fs.existsSync(shown)) { const copy = path.join(dir, 'anterior.jpg'); fs.copyFileSync(shown, copy); backup = copy; } } catch { /* fica o endereço */ }
    p.wallpaperBackup = backup;
  }
  await sys.setWallpaper(file);
  p.appliedWallpaper = applied;
  writePerso(p);
  return true;
}
// Papel de parede oficial (desenhado pelo próprio Leve na resolução da tela): chega como PNG.
ipcMain.handle('perso:applyWallpaper', safe(async (id, dataUrl) => {
  const m = String(dataUrl || '').match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('Imagem inválida.');
  const dir = path.join(app.getPath('userData'), 'papeis-de-parede');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, String(id).replace(/[^\w-]/g, '') + '.png');
  fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
  return useWallpaper(file, String(id));
}));
ipcMain.handle('perso:pickWallpaper', safe(async () => {
  const r = await dialog.showOpenDialog(win, { title: L.t('Escolha uma imagem para o papel de parede'), filters: [{ name: L.t('Imagens'), extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return false;
  return useWallpaper(r.filePaths[0], 'arquivo');
}));
ipcMain.handle('perso:restoreWallpaper', safe(async () => {
  const p = readPerso();
  if (!p.wallpaperBackup) throw new Error('Não há papel de parede anterior guardado.');
  await sys.setWallpaper(p.wallpaperBackup);
  delete p.wallpaperBackup; delete p.appliedWallpaper; writePerso(p);
  return true;
}));

// Desinstalar um app da loja. Apps da família: fecha, desinstala sem perguntas e apaga as sobras
// listadas no catálogo (configurações, cache de atualização). Outros: abre o desinstalador oficial.
const LEFTOVER_ROOTS = ['APPDATA', 'LOCALAPPDATA', 'TEMP'];
function safeLeftover(p, entry) {
  // Só pastas dentro de AppData/Temp do usuário e com o nome do app no caminho (nada amplo).
  const m = String(p).match(/^%([A-Z]+)%\\(.+)$/i);
  if (!m || !LEFTOVER_ROOTS.includes(m[1].toUpperCase())) return null;
  const base = process.env[m[1].toUpperCase()];
  if (!base) return null;
  const full = path.resolve(base, m[2]);
  if (!full.toLowerCase().startsWith(path.resolve(base).toLowerCase() + path.sep)) return null;
  const words = [entry.id, entry.name].map((x) => String(x).toLowerCase());
  if (!words.some((w) => w.length > 2 && full.toLowerCase().includes(w))) return null;
  return full;
}
ipcMain.handle('store:uninstall', safe(async (id) => {
  const entry = store.findApp(String(id));
  if (!entry) throw new Error('App não encontrado na loja.');
  if (entry.id === 'leve') throw new Error('Para desinstalar o Leve, use as Configurações do Windows.');
  let re;
  try { re = new RegExp(entry.detect, 'i'); } catch { throw new Error('Não sei identificar esse app.'); }
  const prog = (await sys.listPrograms()).find((p) => re.test(p.name));
  if (!prog) throw new Error(`Não achei o ${entry.name} instalado.`);
  const official = entry.badges && entry.badges.official;
  if (official) {
    // Fecha o app antes (senão o desinstalador não consegue apagar os arquivos).
    for (const n of [].concat(entry.process || entry.name.replace(/\s+/g, ''))) {
      await new Promise((r) => execFile('taskkill.exe', ['/IM', String(n).replace(/\.exe$/i, '') + '.exe', '/F'], { windowsHide: true }, () => r()));
    }
    await new Promise((r) => setTimeout(r, 800));
    const quiet = await sys.uninstallQuiet(prog.id);
    if (!quiet) { await sys.uninstallProgram(prog.id); return { opened: true }; }
    const removed = [];
    for (const p of entry.leftovers || []) {
      const full = safeLeftover(p, entry);
      if (full && fs.existsSync(full)) { try { fs.rmSync(full, { recursive: true, force: true }); removed.push(path.basename(full)); } catch { /* em uso: fica */ } }
    }
    return { done: true, removed };
  }
  await sys.uninstallProgram(prog.id);
  return { opened: true };
}));
// Quais programas estão abertos agora (só os nomes), para a loja mostrar "Em uso".
const { execFile } = require('child_process');
ipcMain.handle('store:running', safe(() => new Promise((resolve) => {
  execFile('tasklist.exe', ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
    if (err) return resolve([]);
    const names = new Set();
    for (const line of String(out).split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)"/);
      if (m) names.add(m[1].replace(/\.exe$/i, '').toLowerCase());
    }
    resolve([...names]);
  });
})));
ipcMain.handle('store:shortcut', safe(async (id) => {
  const entry = store.findApp(String(id));
  if (!entry) throw new Error('App não encontrado na loja.');
  const sa = await findStartApp(entry);
  if (!sa) throw new Error(`Não achei o ${entry.name} instalado.`);
  return sys.createDesktopShortcut(entry.name, sa.appId);
}));
ipcMain.handle('store:install', safe(async (id) => {
  const entry = store.findApp(String(id)); // link e impressão digital vêm do catálogo baixado, não da tela
  if (!entry) throw new Error('App não encontrado na loja.');
  return store.install(entry, (s) => send('store:progress', { id: entry.id, ...s }));
}));
ipcMain.handle('store:saveWave', safe(async (id) => {
  const entry = store.findApp(String(id));
  if (!entry) throw new Error('App não encontrado na loja.');
  const r = await dialog.showSaveDialog(win, { title: L.t('Salvar atalho .wave'), defaultPath: path.join(app.getPath('desktop'), `${entry.name}.wave`), filters: [{ name: 'Atalho da loja do Leve', extensions: ['wave'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  store.writeWave(r.filePath, entry);
  return { path: r.filePath };
}));
// Apoiar o projeto / suporte (dados do apoio.json do site, iguais aos da Ilha).
const support = require('./support');
const L = require('./lang');
ipcMain.handle('support:get', safe(() => support.get().then((s) => ({ pix: s.pix, links: s.links, support: s.support }))));
ipcMain.handle('support:mail', safe((to) => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) throw new Error('E-mail inválido.'); shell.openExternal('mailto:' + to + '?subject=' + encodeURIComponent('Leve ' + app.getVersion())); return true; }));
ipcMain.handle('clip:write', safe((t) => { clipboard.writeText(String(t || '')); return true; }));
ipcMain.handle('open:external', safe((url) => {
  if (!/^https:\/\/[\w.-]+(\/|$)/.test(String(url))) throw new Error('Link inválido.');
  return shell.openExternal(String(url));
}));

// ---------- Configurações ----------
const autostartTarget = () => (app.isPackaged
  ? { exe: process.execPath, args: ['--autostart'] }
  : { exe: process.execPath, args: [app.getAppPath(), '--autostart'] });
ipcMain.handle('settings:get', safe(async () => ({ autostart: await sys.getAutoStart() })));
ipcMain.handle('settings:autostart', safe(async (enable) => {
  const t = autostartTarget();
  return sys.setAutoStart(!!enable, t.exe, t.args);
}));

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
function setUpd(state) { lastUpdate = state; send('update', state); }
function setupUpdater() {
  if (!app.isPackaged) { setUpd({ state: 'dev' }); return; }
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => setUpd({ state: 'checking' }));
  updater.on('update-available', (i) => setUpd({ state: 'available', version: i.version }));
  updater.on('update-not-available', () => setUpd({ state: 'latest' }));
  updater.on('download-progress', (p) => setUpd({ state: 'downloading', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => {
    setUpd({ state: 'ready', version: i.version });
    notify(L.t('Leve {1} está pronto', i.version), L.t('Reinicie o Leve para usar a versão nova.'), () => send('open-page', 'about'));
  });
  updater.on('error', () => setUpd({ state: 'error' }));
  const check = () => updater.checkForUpdates().catch(() => setUpd({ state: 'error' }));
  setTimeout(check, 4000);
  setInterval(check, 2 * 60 * 60 * 1000);
}

ipcMain.handle('update:check', safe(async () => {
  if (!updater) { send('update', { state: 'dev' }); return false; }
  await updater.checkForUpdates();
  return true;
}));
ipcMain.on('update:install', () => { if (updater) { quitting = true; updater.quitAndInstall(false, true); } });

app.whenReady().then(async () => {
  sys.setDataDir(app.getPath('userData'));
  store.setDataDir(app.getPath('userData'));
  L.set(store.getPrefs().lang || 'auto');
  const startWave = waveFromArgs(process.argv);
  if (startWave) openWave(startWave);
  applyTray(store.getPrefs().tray);
  setTimeout(() => pollNotices().catch(() => {}), 6000);
  setInterval(() => pollNotices().catch(() => {}), 30 * 60 * 1000);
  await sys.detectAdmin().catch(() => false);
  // Abrindo junto com o Windows e com o ícone perto do relógio ligado: não carrega a janela à toa.
  if (AUTOSTART && store.getPrefs().tray) { createdOnce = true; setTimeout(setupUpdater, 4000); }
  else { createWindow(); win.webContents.once('did-finish-load', setupUpdater); }
});

// Sem janela mas com o ícone perto do relógio, o Leve continua rodando (leve, só o essencial).
app.on('window-all-closed', () => { if (quitting || !store.getPrefs().tray) app.quit(); });
