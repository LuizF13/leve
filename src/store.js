// Loja do Leve: catálogo, salvos, preferências e instalação segura.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const CATALOG_URL = 'https://raw.githubusercontent.com/LuizF13/leve/main/catalog/catalog.json';

// O servidor raw do GitHub guarda cópias antigas do "main" por vários minutos.
// Pegando o número do último commit (sem usar a API, que tem limite), o arquivo vem sempre atualizado.
let headCache = { sha: null, at: 0 };
async function latestSha() {
  if (headCache.sha && Date.now() - headCache.at < 60000) return headCache.sha;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch('https://github.com/LuizF13/leve.git/info/refs?service=git-upload-pack', { signal: ctrl.signal, headers: { 'User-Agent': 'git/2.0 (leve)' } });
    clearTimeout(t);
    const m = (await res.text()).match(/([0-9a-f]{40}) refs\/heads\/main/);
    if (m) headCache = { sha: m[1], at: Date.now() };
  } catch { /* usa o main mesmo */ }
  return headCache.sha;
}
async function freshUrl(url) {
  const sha = await latestSha();
  return sha ? url.replace('/main/', `/${sha}/`) : `${url}?t=${Date.now()}`;
}
const BUNDLED = path.join(__dirname, '..', 'catalog', 'catalog.json');

let dataDir = os.tmpdir();
const file = (name) => path.join(dataDir, name);
const readJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; } };
const writeJson = (name, value) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file(name), JSON.stringify(value, null, 2)); };

function setDataDir(dir) { dataDir = dir; }

// ---------- Catálogo ----------
// Busca a versão mais nova no GitHub; sem internet, usa a última salva ou a que veio com o app.
let lastCatalog = null;
const findApp = (id) => (lastCatalog && lastCatalog.apps.find((a) => a.id === id)) || null;

// mode 'fast': responde na hora com a última lista salva (ou a que veio no app).
async function getCatalog(mode) {
  if (mode === 'fast') {
    const cached = readJson('catalogo-cache.json', null);
    lastCatalog = cached ? { ...cached, source: 'cache' } : { ...JSON.parse(fs.readFileSync(BUNDLED, 'utf8')), source: 'bundled' };
    return lastCatalog;
  }
  lastCatalog = await loadCatalog();
  return lastCatalog;
}

async function loadCatalog() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(await freshUrl(CATALOG_URL), { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (!Array.isArray(data.apps)) throw new Error('catálogo inválido');
    writeJson('catalogo-cache.json', data);
    return { ...data, source: 'online' };
  } catch {
    const cached = readJson('catalogo-cache.json', null);
    if (cached) return { ...cached, source: 'cache' };
    return { ...JSON.parse(fs.readFileSync(BUNDLED, 'utf8')), source: 'bundled' };
  }
}

// ---------- Avisos ----------
// Você escreve os avisos em catalog/avisos.json no GitHub; todo mundo recebe.
const NOTICES_URL = 'https://raw.githubusercontent.com/LuizF13/leve/main/catalog/avisos.json';
async function getNotices() {
  let items = [];
  try {
    const res = await fetch(await freshUrl(NOTICES_URL));
    if (res.ok) { items = (await res.json()).avisos || []; writeJson('avisos-cache.json', items); }
  } catch { items = readJson('avisos-cache.json', []); }
  items = items
    .filter((a) => a && a.id && a.titulo)
    .map((a) => ({ id: String(a.id), title: String(a.titulo), text: String(a.texto || ''), date: a.data || null, link: /^https:\/\//.test(a.link || '') ? a.link : null }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const seen = readJson('avisos-vistos.json', []);
  return { items: items.map((a) => ({ ...a, unread: !seen.includes(a.id) })), seen };
}
function markNoticesRead(ids) {
  const seen = new Set(readJson('avisos-vistos.json', []));
  ids.forEach((id) => seen.add(String(id)));
  writeJson('avisos-vistos.json', [...seen]);
}
// Avisos já notificados no Windows (para não repetir a notificação).
const getNotified = () => readJson('avisos-notificados.json', []);
const addNotified = (ids) => writeJson('avisos-notificados.json', [...new Set([...getNotified(), ...ids])]);

// ---------- Preferências e salvos ----------
const DEFAULT_PREFS = { interests: null, onboarded: false, notify: false, tray: false, windowStyle: 'mac', theme: 'light', loaderColor: 'leve' };
const getPrefs = () => ({ ...DEFAULT_PREFS, ...readJson('preferencias.json', {}) });
function setPrefs(patch) { const p = { ...getPrefs(), ...patch }; writeJson('preferencias.json', p); return p; }

const getSaved = () => readJson('salvos.json', []);
function toggleSaved(id) {
  const list = getSaved();
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  writeJson('salvos.json', next);
  return next;
}

// ---------- Instalação segura ----------
// 1) baixa do Release do GitHub  2) confere a impressão digital SHA-256 com a do catálogo
// 3) passa o Windows Defender no arquivo  4) abre o instalador oficial
function defenderScan(target) {
  const exe = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe');
  if (!fs.existsSync(exe)) return Promise.resolve({ available: false });
  return new Promise((resolve) => {
    const p = spawn(exe, ['-Scan', '-ScanType', '3', '-File', target, '-DisableRemediation'], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.on('close', (code) => resolve({ available: true, clean: code === 0, threat: code === 2, code, out: out.slice(-400) }));
    p.on('error', () => resolve({ available: false }));
  });
}

async function install(app, onStep, { dryRun = false } = {}) {
  const latest = app && app.latest;
  if (!latest || !latest.url || !latest.sha256) throw new Error('Esse app ainda não tem instalador disponível.');
  if (!/^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\//.test(latest.url)) throw new Error('Endereço de download não confiável.');

  const dir = path.join(os.tmpdir(), 'leve-downloads', app.id);
  fs.mkdirSync(dir, { recursive: true });
  const safeName = path.basename(latest.assetName || 'instalador.exe').replace(/[^\w.\- ]/g, '_');
  const target = path.join(dir, safeName);

  // 1) Download com progresso, calculando a impressão digital ao mesmo tempo.
  onStep({ step: 'download', percent: 0 });
  const res = await fetch(latest.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Falha ao baixar (${res.status}).`);
  const total = Number(res.headers.get('content-length')) || latest.size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(target);
  let got = 0;
  let lastPct = -1;
  for await (const chunk of res.body) {
    hash.update(chunk);
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    got += chunk.length;
    const pct = total ? Math.floor((got / total) * 100) : 0;
    if (pct !== lastPct) { lastPct = pct; onStep({ step: 'download', percent: pct, got, total }); }
  }
  await new Promise((r) => out.end(r));

  // 2) Impressão digital: o arquivo precisa ser idêntico ao que foi aprovado.
  onStep({ step: 'hash' });
  const sha = hash.digest('hex');
  if (sha.toLowerCase() !== latest.sha256.toLowerCase()) {
    fs.rmSync(target, { force: true });
    throw new Error('O arquivo baixado é diferente do aprovado na loja. Instalação cancelada por segurança.');
  }

  // 3) Antivírus do Windows.
  onStep({ step: 'scan' });
  const scan = await defenderScan(target);
  if (scan.available && !scan.clean) {
    fs.rmSync(target, { force: true });
    throw new Error(scan.threat ? 'O Windows Defender encontrou uma ameaça. O arquivo foi apagado.' : 'O Windows Defender não conseguiu analisar o arquivo. Instalação cancelada.');
  }

  if (dryRun) { fs.rmSync(target, { force: true }); return { ok: true, sha256: sha, defender: scan.available, dryRun: true }; }

  // 4) Instala. Apps oficiais da família (Ilha, Barra...) instalam direto, sem assistente, e o Leve
  //    espera terminar; os outros abrem o instalador oficial (o Windows cuida das permissões dele).
  const SILENT_OK = new Set(['/S', '/silent', '/verysilent', '/quiet', '/qn', '/norestart']);
  const silent = app.badges && app.badges.official && Array.isArray(app.silentArgs) && app.silentArgs.length && app.silentArgs.every((x) => SILENT_OK.has(x));
  onStep({ step: 'install', silent: !!silent });
  await new Promise((resolve, reject) => {
    const file = target.replace(/'/g, "''");
    const cmd = silent ? `Start-Process -FilePath '${file}' -ArgumentList '${app.silentArgs.join(' ')}' -Wait` : `Start-Process -FilePath '${file}'`;
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd], { windowsHide: true });
    ps.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Não consegui abrir o instalador.'))));
    ps.on('error', reject);
  });
  if (silent) fs.rmSync(target, { force: true });
  onStep({ step: 'done', defender: scan.available, silent: !!silent });
  return { ok: true, sha256: sha, defender: scan.available, silent: !!silent };
}

// ---------- Instalação por comando oficial (ex.: Spicetify) ----------
// Só aceita "iwr -useb <script .ps1 no GitHub do próprio dono do app> | iex".
function commandStep(app, index) {
  const step = app && app.install && app.install.type === 'command' && app.install.steps && app.install.steps[index];
  if (!step) throw new Error('Esse app não tem comando de instalação.');
  const owner = String(app.repo || '').split('/')[0];
  const re = new RegExp(`^iwr -useb https://raw\\.githubusercontent\\.com/${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[\\w.-]+/[\\w./-]+\\.ps1 \\| iex$`, 'i');
  if (!owner || !re.test(step.command)) throw new Error('Comando fora do GitHub oficial do app. Bloqueado por segurança.');
  return step;
}

// Roda como usuário normal (o Explorer abre o .cmd fora do modo administrador do Leve), numa janela visível.
function runCommandStep(app, index) {
  const step = commandStep(app, index);
  const dir = path.join(os.tmpdir(), 'leve-comandos');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${app.id}-${index}.cmd`);
  const ps = step.command.replace(/"/g, '\\"');
  fs.writeFileSync(file, `@echo off\r\ntitle ${app.name} - ${step.label}\r\necho Leve: rodando o comando oficial do ${app.name}\r\necho ${step.command.replace(/[|&<>^]/g, '^$&')}\r\necho.\r\npowershell -NoProfile -ExecutionPolicy Bypass -Command "${ps}"\r\necho.\r\necho Pronto. Pode fechar esta janela.\r\npause >nul\r\n`);
  spawn('explorer.exe', [file], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return { ok: true };
}

// Apps sem atalho no menu Iniciar (ferramentas de linha de comando) são detectados pelo arquivo.
function installedByPath(apps) {
  return (apps || [])
    .filter((a) => a.detectPath)
    .filter((a) => fs.existsSync(a.detectPath.replace(/%([^%]+)%/g, (_, v) => process.env[v] || '')))
    .map((a) => a.name);
}

// ---------- Arquivos .wave ----------
// Um .wave é um atalho para um app da loja: dois cliques abrem o Leve na página do app.
function readWave(p) {
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (data && typeof data.app === 'string' && /^[a-z0-9-]+$/.test(data.app)) return data.app;
  } catch { /* inválido */ }
  return null;
}
function writeWave(p, app) {
  fs.writeFileSync(p, JSON.stringify({ format: 'leve-wave', version: 1, app: app.id, name: app.name, repo: app.repo || null }, null, 2));
}

module.exports = { getNotices, markNoticesRead, getNotified, addNotified, setDataDir, getCatalog, findApp, commandStep, runCommandStep, installedByPath, lastApps: () => (lastCatalog ? lastCatalog.apps : []), getPrefs, setPrefs, getSaved, toggleSaved, install, readWave, writeWave };
