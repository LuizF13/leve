/* global ICONS, leve */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<i data-icon="${name}">${ICONS[name] || ''}</i>`;
const appInfo = { admin: false, packaged: false, version: '' };

function paintIcons(root = document) {
  $$('i[data-icon]', root).forEach((el) => { if (!el.innerHTML) el.innerHTML = ICONS[el.dataset.icon] || ''; });
}

function fmtBytes(b) {
  if (b >= 1024 ** 3) return (b / 1024 ** 3).toFixed(1).replace('.', ',') + ' GB';
  if (b >= 1024 ** 2) return Math.round(b / 1024 ** 2) + ' MB';
  return Math.round(b / 1024) + ' KB';
}

function fmtUptime(s) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}min`;
  return `${m} min`;
}

function toast(text, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'ok' ? 'check' : 'danger')}<span>${esc(text)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 3200);
}

function confirmSheet({ title, text, ok = 'Confirmar', img }) {
  return new Promise((resolve) => {
    $('#sheetTitle').textContent = title;
    $('#sheetText').textContent = text;
    $('#sheetOk').textContent = ok;
    $('#sheetIcon').src = img || 'logo.png';
    $('#sheet').classList.remove('hidden');
    const done = (v) => { $('#sheet').classList.add('hidden'); $('#sheetOk').onclick = $('#sheetCancel').onclick = null; resolve(v); };
    $('#sheetOk').onclick = () => done(true);
    $('#sheetCancel').onclick = () => done(false);
  });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet').classList.contains('hidden')) $('#sheetCancel').click(); });

// Ícones reais dos programas, carregados aos poucos.
const iconCache = new Map();
async function loadIcon(file) {
  if (!file) return null;
  if (iconCache.has(file)) return iconCache.get(file);
  const p = leve.icon(file).then((r) => (r.ok ? r.data : null));
  iconCache.set(file, p);
  return p;
}
function iconSlot(file, fallback = 'box') {
  return `<div class="app-icon" data-file="${esc(file || '')}">${icon(fallback)}</div>`;
}
function hydrateIcons(root) {
  $$('.app-icon[data-file]', root).forEach(async (el) => {
    const url = await loadIcon(el.dataset.file);
    if (url) el.innerHTML = `<img src="${url}" alt="" />`;
  });
}

// ---------- Janela ----------
$$('[data-win]').forEach((b) => b.addEventListener('click', () => leve.window[b.dataset.win]()));
window.addEventListener('blur', () => document.body.classList.add('blurred'));
window.addEventListener('focus', () => document.body.classList.remove('blurred'));

// ---------- Navegação ----------
const TITLES = {
  home: 'Início', explore: 'Explorar', library: 'Meus apps', saved: 'Salvos', personalize: 'Personalizar', detail: 'App', submit: 'Enviar app', notices: 'Avisos', settings: 'Configurações',
  overview: 'Visão geral', apps: 'Aplicativos abertos', startup: 'Inicialização', uninstall: 'Desinstalar', about: 'Sobre e atualizações'
};
const SEARCHABLE = new Set(['apps', 'startup', 'uninstall']);
const NO_REFRESH = new Set(['about', 'detail', 'submit', 'settings', 'notices', 'saved']);
let current = 'home';
// As telas da loja (renderer/store.js) se registram aqui.
const pageHooks = {};

function go(page, opts = {}) {
  current = page;
  const navPage = page === 'detail' ? opts.from || null : page;
  $$('.nav').forEach((n) => n.classList.toggle('active', n.dataset.page === navPage));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
  $('#pageTitle').textContent = opts.title || TITLES[page];
  $('#searchBox').classList.toggle('hidden', !SEARCHABLE.has(page));
  $('#refresh').classList.toggle('hidden', NO_REFRESH.has(page));
  $('#search').value = '';
  $('#scroller').scrollTop = 0;
  load(page);
}
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'f' && SEARCHABLE.has(current)) { e.preventDefault(); $('#search').focus(); }
});
$$('.nav').forEach((n) => n.addEventListener('click', () => go(n.dataset.page)));
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => go(b.dataset.goto)));
$('#refresh').addEventListener('click', () => load(current, true));
$('#search').addEventListener('input', () => render(current));

const state = { apps: null, startup: null, programs: null };
const loaders = {
  overview: async () => { await loadStats(); await fetchList('apps'); },
  apps: () => fetchList('apps'),
  startup: () => fetchList('startup'),
  uninstall: () => fetchList('programs'),
  about: () => {}
};
const api = { apps: () => leve.apps.list(), startup: () => leve.startup.list(), programs: () => leve.programs.list() };

async function load(page, force) {
  if (pageHooks[page]) { $('#refresh').classList.add('spin'); try { await pageHooks[page](force); } finally { $('#refresh').classList.remove('spin'); } return; }
  if (!loaders[page]) return;
  const key = page === 'uninstall' ? 'programs' : page;
  if (!force && state[key]) { render(page); }
  $('#refresh').classList.add('spin');
  try { await loaders[page](); } finally { $('#refresh').classList.remove('spin'); }
}

async function fetchList(key) {
  const r = await api[key]();
  if (!r.ok) { toast(r.error, 'err'); return; }
  state[key] = r.data;
  render(current);
}

function filterBy(list, fields) {
  const q = $('#search').value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((x) => fields.some((f) => String(x[f] || '').toLowerCase().includes(q)));
}

function updateCounts() {
  const n = (x) => (x ? String(x.length) : '');
  $('#countApps').textContent = n(state.apps);
  $('#countStartup').textContent = state.startup ? `${state.startup.filter((s) => s.state === 'on').length} ligados` : '';
  $('#appsCount').textContent = state.apps ? `${state.apps.length} aplicativos` : '';
  $('#startupCount').textContent = state.startup ? `${state.startup.filter((s) => s.state === 'on').length} de ${state.startup.length} ligados` : '';
  $('#programsCount').textContent = state.programs ? `${state.programs.length} programas` : '';
}

function render(page) {
  updateCounts();
  if (page === 'overview') renderTop();
  if (page === 'apps') renderApps();
  if (page === 'startup') renderStartup();
  if (page === 'uninstall') renderPrograms();
}

// ---------- Visão geral ----------
function setMeter(valueId, barId, pct) {
  $(valueId).textContent = pct + '%';
  const bar = $(barId);
  bar.style.width = pct + '%';
  bar.parentElement.classList.toggle('hot', pct >= 90);
}

async function loadStats() {
  const r = await leve.stats();
  if (!r.ok) return;
  const s = r.data;
  const used = s.totalMem - s.freeMem;
  setMeter('#cpuValue', '#cpuBar', s.cpu);
  setMeter('#ramValue', '#ramBar', Math.round((used / s.totalMem) * 100));
  $('#cpuName').textContent = s.cpuName.replace(/\s+/g, ' ').replace(/ \d+-Core Processor/i, '');
  $('#ramText').textContent = `${fmtBytes(used)} usados de ${fmtBytes(s.totalMem)} · ${fmtBytes(s.freeMem)} livres`;
  $('#uptime').textContent = fmtUptime(s.uptime);
}
setInterval(() => { if (current === 'overview') loadStats(); }, 2500);

function renderTop() {
  const el = $('#topApps');
  if (!state.apps) return;
  const top = state.apps.slice(0, 6);
  if (!top.length) { el.innerHTML = '<div class="empty">Nada pesado aberto agora.</div>'; return; }
  el.innerHTML = top.map((a) => appRow(a, true)).join('');
  bindAppRows(el);
}

// ---------- Aplicativos abertos ----------
const APP_STATE = {
  open: '<span class="badge solid"><span class="dot"></span>Janela aberta</span>',
  minimized: '<span class="badge outline">Minimizado</span>',
  background: '<span class="badge soft">Segundo plano</span>'
};

function appRow(a, compact) {
  const max = state.apps[0]?.memory || 1;
  const sub = [a.company, a.pids.length > 1 ? `${a.pids.length} processos` : a.exe].filter(Boolean).join(' · ');
  return `<div class="row" data-key="${esc(a.key)}">
    ${iconSlot(a.path, 'window')}
    <div class="row-main">
      <div class="row-title"><span>${esc(a.name)}</span>${APP_STATE[a.state] || ''}</div>
      <div class="row-sub">${esc(sub)}</div>
    </div>
    ${compact ? '' : `<div class="membar"><span style="width:${Math.max(3, (a.memory / max) * 100)}%"></span></div>`}
    <div class="row-meta">${fmtBytes(a.memory)}</div>
    <button class="btn danger-outline" data-close>Fechar</button>
  </div>`;
}

function renderApps() {
  const el = $('#appsList');
  if (!state.apps) return;
  const list = filterBy(state.apps, ['name', 'exe', 'company']);
  el.innerHTML = list.length ? list.map((a) => appRow(a)).join('') : '<div class="empty">Nenhum aplicativo encontrado.</div>';
  bindAppRows(el);
}

function bindAppRows(el) {
  hydrateIcons(el);
  $$('[data-close]', el).forEach((btn) => btn.addEventListener('click', async () => {
    const key = btn.closest('.row').dataset.key;
    const app = state.apps.find((x) => x.key === key);
    if (!app) return;
    const img = await loadIcon(app.path);
    const ok = await confirmSheet({ title: `Fechar ${app.name}?`, text: 'O que não estiver salvo nesse programa pode ser perdido.', ok: 'Fechar', img });
    if (!ok) return;
    btn.disabled = true;
    let r = await leve.apps.close(app.pids);
    if (r.ok && r.data.error) r = { ok: false, error: r.data.error };
    if (r.ok && r.data.needsAdmin) {
      const again = await confirmSheet({ title: 'Precisa de permissão', text: `${app.name} roda como administrador. O Windows vai pedir sua confirmação para fechar.`, ok: 'Continuar', img });
      if (again) r = await leve.apps.closeAdmin(app.pids); else { btn.disabled = false; return; }
    }
    if (r.ok) { toast(`${app.name} foi fechado`); state.apps = state.apps.filter((x) => x.key !== key); render(current); setTimeout(() => fetchList('apps'), 1200); }
    else { toast(r.error, 'err'); btn.disabled = false; }
  }));
}

// ---------- Inicialização ----------
function startupRow(s) {
  const badges = [
    s.running ? '<span class="badge solid"><span class="dot"></span>Aberto agora</span>' : '',
    s.kind === 'uwp' ? '<span class="badge outline">Microsoft Store</span>' : '',
    s.admin && !appInfo.admin ? `<span class="badge soft" title="O Windows pede confirmação para mudar">${icon('lock')}Admin</span>` : '',
    !s.exists ? '<span class="badge soft">Programa não encontrado</span>' : '',
    s.locked ? `<span class="badge soft">${icon('lock')}Bloqueado pelo Windows</span>` : ''
  ].join('');
  const sub = [s.company, s.kind === 'uwp' ? 'App da Microsoft Store' : s.exe || s.command].filter(Boolean).join(' · ');
  return `<div class="row" data-i="${state.startup.indexOf(s)}">
      ${iconSlot(s.logo || s.exe, 'startup')}
      <div class="row-main">
        <div class="row-title"><span>${esc(s.label)}</span>${badges}</div>
        <div class="row-sub" title="${esc(s.exe || s.command)}">${esc(sub)}</div>
      </div>
      ${s.addedByLeve ? '<button class="btn ghost" data-remove>Remover</button>' : ''}
      <span class="row-meta">${s.state === 'on' ? 'Abre sozinho' : 'Desligado'}</span>
      <label class="switch${s.locked ? ' busy' : ''}"><input type="checkbox" ${s.state === 'on' ? 'checked' : ''} ${s.locked ? 'disabled' : ''} /><span class="track"></span></label>
    </div>`;
}

function renderStartup() {
  const el = $('#startupList');
  if (!state.startup) return;
  const list = filterBy(state.startup, ['label', 'command', 'company']);
  if (!list.length) { el.innerHTML = '<div class="empty">Nada encontrado.</div>'; return; }
  const on = list.filter((s) => s.state === 'on');
  const off = list.filter((s) => s.state !== 'on');
  el.innerHTML =
    (on.length ? `<div class="list-section">Abrem junto com o Windows · ${on.length}</div>${on.map(startupRow).join('')}` : '') +
    (off.length ? `<div class="list-section">Desligados · ${off.length}</div>${off.map(startupRow).join('')}` : '');
  hydrateIcons(el);

  $$('.switch input', el).forEach((inp) => inp.addEventListener('change', async () => {
    const row = inp.closest('.row');
    const item = state.startup[Number(row.dataset.i)];
    const enable = inp.checked;
    const sw = inp.parentElement;
    const meta = $('.row-meta', row);
    sw.classList.add('busy');
    meta.textContent = 'Salvando…';
    const r = await leve.startup.set(item, enable);
    sw.classList.remove('busy');
    if (r.ok) {
      item.state = enable ? 'on' : 'off';
      meta.textContent = enable ? 'Abre sozinho' : 'Desligado';
      updateCounts();
      toast(enable ? `${item.label} vai abrir com o Windows` : `${item.label} não abre mais sozinho`);
    } else {
      inp.checked = !enable;
      meta.textContent = enable ? 'Desligado' : 'Abre sozinho';
      toast(r.error, 'err');
    }
  }));

  $$('[data-remove]', el).forEach((btn) => btn.addEventListener('click', async () => {
    const item = state.startup[Number(btn.closest('.row').dataset.i)];
    const ok = await confirmSheet({ title: `Remover ${item.label}?`, text: 'Ele sai da lista de inicialização. O programa continua instalado.', ok: 'Remover', img: await loadIcon(item.exe) });
    if (!ok) return;
    const r = await leve.startup.remove(item);
    if (r.ok) { toast(`${item.label} saiu da inicialização`); fetchList('startup'); } else toast(r.error, 'err');
  }));
}

$('#addStartup').addEventListener('click', async () => {
  const r = await leve.startup.add();
  if (!r.ok) { toast(r.error, 'err'); return; }
  if (r.data.canceled) return;
  toast(`${r.data.name} vai abrir junto com o Windows`);
  fetchList('startup');
});

// ---------- Desinstalar ----------
function renderPrograms() {
  const el = $('#programsList');
  if (!state.programs) return;
  const list = filterBy(state.programs, ['name', 'publisher']);
  if (!list.length) { el.innerHTML = '<div class="empty">Nenhum programa encontrado.</div>'; return; }
  el.innerHTML = list.map((p) => {
    const sub = [p.publisher, p.version && `v${p.version}`, p.sizeKB && fmtBytes(p.sizeKB * 1024)].filter(Boolean).join(' · ');
    const action = p.essential
      ? `<span class="badge soft">${icon('lock')}Protegido</span>`
      : `<button class="btn danger-outline" data-uninstall>${icon('uninstall')}Desinstalar</button>`;
    return `<div class="row" data-id="${esc(p.id)}">
      ${iconSlot(p.icon, 'box')}
      <div class="row-main"><div class="row-title"><span>${esc(p.name)}</span></div><div class="row-sub">${esc(sub)}</div></div>
      ${action}
    </div>`;
  }).join('');
  hydrateIcons(el);
  $$('[data-uninstall]', el).forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.closest('.row').dataset.id;
    const prog = state.programs.find((x) => x.id === id);
    const img = await loadIcon(prog.icon);
    const ok = await confirmSheet({ title: `Desinstalar ${prog.name}?`, text: 'Vai abrir o desinstalador oficial do programa. Siga os passos dele para terminar.', ok: 'Desinstalar', img });
    if (!ok) return;
    btn.disabled = true;
    const r = await leve.programs.uninstall(id);
    btn.disabled = false;
    if (r.ok) toast('Desinstalador aberto. Quando terminar, atualize a lista.');
    else toast(r.error, 'err');
  }));
}

// ---------- Atualizações ----------
const updateText = {
  dev: 'Atualização automática funciona no app instalado.',
  checking: 'Procurando atualizações…',
  latest: 'Você está na versão mais recente.',
  available: 'Versão nova encontrada, baixando…',
  downloading: 'Baixando atualização…',
  ready: 'Atualização pronta para instalar.',
  error: 'Não foi possível procurar atualizações agora.'
};

leve.update.on((u) => {
  $('#updateStatus').textContent = updateText[u.state] + (u.version ? ` (v${u.version})` : '');
  const card = $('#updateCard');
  const show = ['available', 'downloading', 'ready'].includes(u.state);
  card.classList.toggle('hidden', !show);
  if (!show) return;
  $('#updateTitle').textContent = u.state === 'ready' ? `Versão ${u.version} pronta` : 'Atualizando o Leve';
  $('#updateText').textContent = u.state === 'ready' ? 'Reinicie para usar a versão nova.' : `Baixando${u.percent != null ? ` ${u.percent}%` : '…'}`;
  $('#updateProgress').classList.toggle('hidden', u.state === 'ready');
  $('#updateProgress span').style.width = (u.percent || 0) + '%';
  $('#updateInstall').classList.toggle('hidden', u.state !== 'ready');
});
$('#updateInstall').addEventListener('click', () => leve.update.install());
$('#checkUpdates').addEventListener('click', async () => {
  $('#updateStatus').textContent = updateText.checking;
  const r = await leve.update.check();
  if (!r.ok) $('#updateStatus').textContent = updateText.error;
});

// ---------- Permissão de administrador ----------
$('#adminBtn').addEventListener('click', async () => {
  const r = await leve.relaunchAdmin();
  if (!r.ok) toast(r.error, 'err');
});

// ---------- Início ----------
(async () => {
  paintIcons();
  const info = await leve.info();
  if (info.ok) {
    Object.assign(appInfo, info.data);
    $('#versionText').textContent = `Versão ${info.data.version}`;
    if (!info.data.packaged) $('#updateStatus').textContent = updateText.dev;
    $('#adminOn').classList.toggle('hidden', !info.data.admin);
    $('#adminOff').classList.toggle('hidden', !!info.data.admin);
  }
  // A loja (store.js) abre a primeira tela depois de carregar o catálogo.
  // Espera todos os scripts da página carregarem antes de começar.
  const begin = () => (window.startStore ? window.startStore() : go('home'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true }); else begin();
})();

// ---------- Apoiar o projeto e suporte (página Sobre) ----------
(function () {
  let sup = null;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function loadSupport() {
    const r = await leve.support.get();
    sup = r.ok ? r.data : { pix: null, links: [], support: {} };
    const has = !!(sup.pix || sup.links.length);
    $('#supportEmpty').textContent = has ? '' : 'As formas de apoio vão aparecer aqui em breve. Obrigado pela intenção!';
    $('#supportEmpty').classList.toggle('hidden', has);
    $('#supportPix').classList.toggle('hidden', !sup.pix);
    if (sup.pix) $('#pixQr').src = sup.pix.qr;
    const isLink = !!(sup.pix && sup.pix.link);
    $('#pixBankTxt').classList.toggle('hidden', isLink);
    $('#pixCopy').classList.toggle('hidden', isLink);
    $('#pixLinkTxt').classList.toggle('hidden', !isLink);
    $('#pixOpen').classList.toggle('hidden', !isLink);
    $('#supportLinks').innerHTML = sup.links.map((l, i) => `<button class="support-link" data-i="${i}"><b>${esc(l.title)}</b>${l.desc ? `<span>${esc(l.desc)}</span>` : ''}</button>`).join('');
    $('#supportMail').classList.toggle('hidden', !sup.support.email);
  }
  $('#supportBtn').addEventListener('click', () => {
    const open = $('#supportPanel').classList.toggle('hidden') === false;
    $('#supportBtn').lastChild.textContent = open ? 'Fechar' : 'Apoiar';
    if (open) loadSupport();
  });
  $('#supportLinks').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b && sup) leve.openExternal(sup.links[Number(b.dataset.i)].url); });
  $('#pixOpen').addEventListener('click', () => { if (sup && sup.pix && sup.pix.link) leve.openExternal(sup.pix.link); });
  $('#pixCopy').addEventListener('click', async () => { if (!sup || !sup.pix) return; await leve.copyText(sup.pix.code); toast('Pix copiado'); });
  $('#supportIssue').addEventListener('click', () => leve.openExternal('https://github.com/LuizF13/leve/issues/new'));
  $('#supportMail').addEventListener('click', () => { if (sup && sup.support.email) leve.support.mail(sup.support.email); });
  // "Apoiar o projeto" só aparece quando há uma forma de apoio configurada no apoio.json (Pix ou link)
// e ela não foi escondida lá ("apoiar": false).
leve.support.get().then((r) => {
  const d = r.ok ? r.data : null;
  const show = !!d && !(d.raw && d.raw.apoiar === false) && !!(d.pix || d.links.length);
  $('#supportCardApoio').classList.toggle('hidden', !show);
  if (d && d.support.email) $('#supportMail').classList.remove('hidden');
});
})();
