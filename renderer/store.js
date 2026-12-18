/* global leve, $, $$, esc, icon, toast, go, pageHooks, confirmSheet, current, fmtBytes */
// Loja do Leve: Início, Explorar, página do app, Salvos, Enviar, Avisos, Configurações e primeira abertura.

const S = { catalog: null, prefs: {}, saved: [], installed: [], running: [], notices: [], progress: {}, category: null, detailId: null, detailFrom: 'home' };
const SUBMIT_URL = 'https://github.com/LuizF13/leve/issues/new?template=enviar-app.yml';

const INTERESTS = [
  { id: 'jogos', name: 'Jogos e desempenho', icon: 'fire', cats: ['otimizacao', 'audio'] },
  { id: 'visual', name: 'Visual e personalização', icon: 'palette', cats: ['personalizacao', 'wallpapers', 'barra'] },
  { id: 'iphone', name: 'Estilo iPhone e Mac', icon: 'island', cats: ['ilha', 'barra', 'personalizacao'] },
  { id: 'produtividade', name: 'Produtividade', icon: 'apps', cats: ['produtividade'] },
  { id: 'musica', name: 'Música e vídeo', icon: 'music', cats: ['audio', 'ilha'] },
  { id: 'leve', name: 'Deixar o PC leve', icon: 'bolt', cats: ['otimizacao'] }
];

const LEVE_ACTIONS = [
  { label: 'Fechar aplicativos pesados', page: 'apps', icon: 'apps', kw: 'fechar apps aplicativos processos memoria ram pesado travando' },
  { label: 'Controlar a inicialização', page: 'startup', icon: 'startup', kw: 'inicializacao abrir sozinho ligar pc boot startup iniciar windows' },
  { label: 'Desinstalar programas', page: 'uninstall', icon: 'uninstall', kw: 'desinstalar remover apagar programa' },
  { label: 'Ver uso do PC', page: 'overview', icon: 'cpu', kw: 'cpu processador memoria ram desempenho visao geral uso' },
  { label: 'Configurações', page: 'settings', icon: 'settings', kw: 'configuracoes notificacao notificacoes segundo plano abrir com windows interesses' },
  { label: 'Enviar meu app para a loja', page: 'submit', icon: 'upload', kw: 'enviar app desenvolvedor dev publicar loja' }
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const catName = (id) => (S.catalog?.categories.find((c) => c.id === id) || {}).name || '';
const catIcon = (id) => (S.catalog?.categories.find((c) => c.id === id) || {}).icon || 'box';

function fmtCount(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',').replace(/,0$/, '') + ' mi';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.', ',').replace(/,0$/, '') + ' mil';
  return String(n);
}
const plural = (n) => (n === 1 ? '1 app' : `${n} apps`);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(window.I18N ? I18N.current() : 'pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

// Aberto agora? Compara o nome do programa (campo "process" do catálogo, ou o nome do app sem espaços)
// com a lista de programas rodando.
function isRunning(a) {
  if (a.id === 'leve') return true;
  if (!isInstalled(a)) return false;
  const names = (Array.isArray(a.process) ? a.process : [a.process || a.name.replace(/\s+/g, '')]).map((n) => String(n).toLowerCase().replace(/\.exe$/, ''));
  return names.some((n) => S.running.includes(n));
}
function isInstalled(a) {
  if (!a.detect) return false;
  try { const re = new RegExp(a.detect, 'i'); return S.installed.some((n) => re.test(n)); } catch { return false; }
}

// ---------- Pedaços visuais ----------
// Ícones dos apps oficiais vêm junto com o Leve (aparecem mesmo sem internet).
const BUNDLED_ICONS = { leve: 'app-icons/leve.png', ilha: 'app-icons/ilha.png' };
function appIcon(a, size = 'md') {
  const src = BUNDLED_ICONS[a.id] || a.icon || a.iconFallback || '';
  return `<div class="store-icon ${size}">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-fallback data-app-id="${esc(a.id)}" />` : icon(catIcon(a.category))}</div>`;
}
function wireImages(root) {
  $$('img[data-fallback]', root).forEach((img) => img.addEventListener('error', () => {
    const a = S.catalog?.apps.find((x) => x.id === img.dataset.appId);
    // Tenta o avatar do dono do repositório antes de cair no ícone da categoria.
    if (a && a.iconFallback && img.getAttribute('src') !== a.iconFallback) { img.src = a.iconFallback; return; }
    img.parentElement.innerHTML = icon(a ? catIcon(a.category) : 'box');
  }));
}
function seals(a, small) {
  const out = [];
  if (a.badges?.official) out.push(`<span class="seal official${small ? ' sm' : ''}" title="Feito pelo criador do Leve">${icon('verified')}Oficial</span>`);
  else if (a.badges?.verified) out.push(`<span class="seal verified${small ? ' sm' : ''}" title="Testado e aprovado na loja">${icon('verified')}Verificado</span>`);
  if (!small) out.push(a.openSource ? `<span class="seal open">${icon('code')}Código aberto</span>` : `<span class="seal closed">${icon('lock')}Código fechado</span>`);
  return out.join('');
}
function appCard(a) {
  const status = isRunning(a) ? '<span class="badge soft live">Em uso</span>' : isInstalled(a) ? '<span class="badge soft">Instalado</span>' : !a.latest ? '<span class="badge outline">Em breve</span>' : '';
  return `<button class="app-card" data-app="${esc(a.id)}">
    <div class="app-card-top">${appIcon(a)}${status}</div>
    <div class="app-card-name"><strong>${esc(a.name)}</strong>${seals(a, true)}</div>
    <p class="app-card-desc">${esc(a.description)}</p>
    <div class="app-card-meta"><span>${esc(catName(a.category))}</span><span>${icon('download')}${fmtCount(a.stats?.downloads)}</span>${a.stats?.likes ? `<span>${icon('like')}${fmtCount(a.stats.likes)}</span>` : ''}</div>
  </button>`;
}
function appRowCompact(a, i) {
  return `<button class="store-row" data-app="${esc(a.id)}">
    <span class="rank">${i + 1}</span>${appIcon(a, 'sm')}
    <div class="row-main"><div class="row-title"><span>${esc(a.name)}</span>${seals(a, true)}</div><div class="row-sub">${esc(a.description)}</div></div>
    <span class="row-meta">${icon('download')} ${fmtCount(a.stats?.downloads)}</span>
  </button>`;
}
function bindCards(root) {
  wireImages(root);
  $$('[data-app]', root).forEach((el) => el.addEventListener('click', () => openDetail(el.dataset.app, current)));
}
const emptyBox = (text) => `<div class="empty-box">${icon('box')}<p>${esc(text)}</p></div>`;

// ---------- Recomendações ----------
function scoreApp(a) {
  const cats = new Set((S.prefs.interests || []).flatMap((id) => (INTERESTS.find((x) => x.id === id) || {}).cats || []));
  let s = 0;
  if (cats.has(a.category)) s += 100;
  s += Math.log10((a.stats?.downloads || 0) + 1) * 6;
  s += (a.stats?.likes || 0) * 2;
  if (a.badges?.official) s += 25;
  if (a.badges?.verified) s += 10;
  if (!a.latest) s -= 40;
  if (isInstalled(a)) s -= 30;
  return s;
}

// ---------- Início ----------
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
function renderHome() {
  $('#greeting').textContent = greeting();
  if (!S.catalog) return;
  const apps = S.catalog.apps;
  $('#homeChips').innerHTML = S.catalog.categories.map((c) => `<button class="chip" data-cat="${esc(c.id)}">${icon(c.icon)}${esc(c.name)}</button>`).join('');
  $$('#homeChips [data-cat]').forEach((b) => b.addEventListener('click', () => { S.category = b.dataset.cat; go('explore'); }));

  const rec = apps.filter((a) => a.id !== 'leve').sort((a, b) => scoreApp(b) - scoreApp(a)).slice(0, 6);
  $('#recommended').innerHTML = rec.map(appCard).join('') || emptyBox('Nenhum app ainda.');
  $('#officialApps').innerHTML = apps.filter((a) => a.badges?.official).map(appCard).join('');
  $('#popularApps').innerHTML = [...apps].filter((a) => a.latest).sort((a, b) => (b.stats?.downloads || 0) - (a.stats?.downloads || 0)).slice(0, 5).map(appRowCompact).join('');
  bindCards($('#homeSections'));
}

function runSearch(q) {
  const box = $('#searchResults');
  const sections = $('#homeSections');
  const nq = norm(q).trim();
  if (!nq) { box.classList.add('hidden'); sections.classList.remove('hidden'); return; }
  const words = nq.split(/\s+/);
  const hit = (text) => words.every((w) => norm(text).includes(w));
  const apps = (S.catalog?.apps || []).filter((a) => hit([a.name, a.description, a.longDescription, a.developer, catName(a.category), (a.tags || []).join(' ')].join(' ')))
    .sort((a, b) => (norm(b.name).includes(words[0]) - norm(a.name).includes(words[0])) || scoreApp(b) - scoreApp(a));
  const actions = LEVE_ACTIONS.filter((x) => words.some((w) => norm(x.label + ' ' + x.kw).includes(w)));
  box.innerHTML = `
    ${actions.length ? `<div class="section-head"><h2>No Leve</h2></div><div class="action-list">${actions.map((x) => `<button class="action-item" data-page="${x.page}">${icon(x.icon)}<span>${esc(x.label)}</span>${icon('chevron')}</button>`).join('')}</div>` : ''}
    <div class="section-head"><h2>Apps</h2><span class="badge soft">${apps.length}</span></div>
    ${apps.length ? `<div class="app-grid">${apps.map(appCard).join('')}</div>` : emptyBox(`Nada encontrado para "${q}".`)}`;
  box.classList.remove('hidden');
  sections.classList.add('hidden');
  bindCards(box);
  $$('.action-item', box).forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
}
$('#homeSearch').addEventListener('input', (e) => runSearch(e.target.value));
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (current !== 'home') go('home'); setTimeout(() => $('#homeSearch').focus(), 50); }
});

// ---------- Explorar ----------
function renderExplore() {
  if (!S.catalog) return;
  const cats = S.catalog.categories;
  const count = (id) => S.catalog.apps.filter((a) => a.category === id).length;
  $('#catGrid').innerHTML = `<button class="cat-tile${!S.category ? ' active' : ''}" data-cat="">${icon('explore')}<strong>Todos</strong><span>${plural(S.catalog.apps.length)}</span></button>` +
    cats.map((c) => `<button class="cat-tile${S.category === c.id ? ' active' : ''}" data-cat="${esc(c.id)}">${icon(c.icon)}<strong>${esc(c.name)}</strong><span>${plural(count(c.id))}</span></button>`).join('');
  $$('#catGrid [data-cat]').forEach((b) => b.addEventListener('click', () => { S.category = b.dataset.cat || null; renderExplore(); }));
  const list = S.catalog.apps.filter((a) => !S.category || a.category === S.category).sort((a, b) => scoreApp(b) - scoreApp(a));
  $('#exploreTitle').textContent = S.category ? catName(S.category) : 'Todos os apps';
  $('#exploreCount').textContent = plural(list.length);
  $('#exploreList').innerHTML = list.map(appCard).join('') || emptyBox('Ainda não tem apps nessa categoria. Que tal enviar o seu?');
  bindCards($('#exploreList'));
}

// ---------- Salvos ----------
function renderSaved() {
  if (!S.catalog) return;
  const list = S.catalog.apps.filter((a) => S.saved.includes(a.id));
  $('#savedList').innerHTML = list.map(appCard).join('') || emptyBox('Você ainda não salvou nenhum app. Use o botão de salvar na página de um app.');
  bindCards($('#savedList'));
  $('#countSaved').textContent = S.saved.length ? String(S.saved.length) : '';
}

// ---------- Meus apps ----------
async function launch(a) {
  const r = await leve.store.launch(a.id);
  if (r.ok) toast(r.data.self ? 'Você já está no Leve' : isRunning(a) ? `${a.name} já está aberto` : `Iniciando ${a.name}…`); else toast(r.error, 'err');
  setTimeout(refreshRunning, 2500); // o botão vira "Em uso" quando o app abre
}
function renderLibrary() {
  if (!S.catalog) return;
  const list = S.catalog.apps.filter((a) => isInstalled(a));
  $('#countLibrary').textContent = list.length ? String(list.length) : '';
  const el = $('#libraryList');
  el.innerHTML = list.length ? list.map((a) => `
    <div class="lib-card" data-id="${esc(a.id)}">
      ${appIcon(a)}
      <div class="lib-main"><strong>${esc(a.name)}</strong><span>${esc(catName(a.category))}${a.latest?.version ? ` · v${esc(a.latest.version)}` : ''}</span></div>
      <button class="btn ghost icon-only" data-info title="Ver página do app">${icon('about')}</button>
      ${a.id !== 'leve' && a.install?.type !== 'command' ? `<button class="btn ghost icon-only" data-uninstall title="Desinstalar">${icon('uninstall')}</button>` : ''}
      ${a.install?.type === 'command' ? `<button class="btn primary" data-open>${icon('play')}Comandos</button>` : isRunning(a) ? `<button class="btn ghost in-use" data-open title="Já está aberto. Clique para trazer para a frente.">${icon('check')}Em uso</button>` : `<button class="btn primary" data-open>${icon('play')}Iniciar</button>`}
    </div>`).join('') : emptyBox('Nenhum app da loja instalado ainda. Explore a loja e instale o primeiro!');
  wireImages(el);
  $$('.lib-card', el).forEach((card) => {
    const a = S.catalog.apps.find((x) => x.id === card.dataset.id);
    $('[data-open]', card).addEventListener('click', () => (a.install?.type === 'command' ? openDetail(a.id, 'library') : launch(a)));
    $('[data-info]', card).addEventListener('click', () => openDetail(a.id, 'library'));
    $('[data-uninstall]', card)?.addEventListener('click', () => uninstallApp(a));
  });
}

// Desinstalar pela loja. Apps da família: fecha, desinstala direto e apaga as sobras (configurações e
// cache). Outros: abre o desinstalador oficial deles.
async function uninstallApp(a) {
  const official = a.badges && a.badges.official;
  const ok = await confirmSheet({
    title: `Desinstalar ${a.name}?`,
    text: official ? `O Leve fecha o ${a.name}, desinstala e apaga as configurações e sobras dele. Não dá para desfazer (só instalando de novo).` : `O Leve abre o desinstalador oficial do ${a.name}. Siga os passos na janela que abrir.`,
    ok: 'Desinstalar', danger: true,
    img: BUNDLED_ICONS[a.id] || a.icon || a.iconFallback || 'logo.png'
  });
  if (!ok) return;
  S.progress[a.id] = { step: 'uninstall' };
  rerender();
  const r = await leve.store.uninstall(a.id);
  delete S.progress[a.id];
  if (!r.ok) { toast(r.error, 'err'); rerender(); return; }
  if (r.data.done) toast(`${a.name} desinstalado${r.data.removed && r.data.removed.length ? ' e sobras apagadas' : ''}`);
  else toast(`Desinstalador do ${a.name} aberto. Siga os passos nele.`);
  // Confere até sumir da lista de instalados (desinstalador oficial pode demorar).
  const t0 = Date.now();
  const tick = async () => { await refreshInstalled(); if (isInstalled(a) && Date.now() - t0 < 10 * 60000) setTimeout(tick, 3000); else rerender(); };
  tick();
}

// ---------- Página do app ----------
function openDetail(id, from) {
  S.detailId = id;
  S.detailFrom = from && from !== 'detail' ? from : S.detailFrom;
  const a = S.catalog?.apps.find((x) => x.id === id);
  go('detail', { from: S.detailFrom, title: a ? a.name : 'App' });
}
$('#detailBack').addEventListener('click', () => go(S.detailFrom || 'home'));

const STEPS = [
  { id: 'download', label: 'Baixando do GitHub' },
  { id: 'hash', label: 'Conferindo a impressão digital (SHA-256)' },
  { id: 'scan', label: 'Analisando com o Windows Defender' },
  { id: 'install', label: 'Abrindo o instalador oficial' }
];
function progressHtml(p) {
  if (!p) return '';
  const idx = p.step === 'done' ? STEPS.length : STEPS.findIndex((s) => s.id === p.step);
  return `<div class="install-steps">${STEPS.map((s, i) => {
    const st = p.error && i === idx ? 'err' : i < idx ? 'done' : i === idx ? 'now' : '';
    const extra = s.id === 'download' && i === idx && p.percent != null ? ` · ${p.percent}%` : '';
    return `<div class="istep ${st}"><span class="istep-dot">${st === 'done' ? icon('check') : st === 'err' ? icon('alert') : ''}</span>${esc(s.label)}${extra}</div>`;
  }).join('')}${p.step === 'download' && p.percent != null ? `<div class="meter"><span style="width:${p.percent}%"></span></div>` : ''}${p.error ? `<p class="install-error">${esc(p.error)}</p>` : ''}${p.step === 'done' ? '<p class="install-ok">Tudo certo. Siga os passos do instalador que abriu.</p>' : ''}</div>`;
}

function renderDetail() {
  const a = S.catalog?.apps.find((x) => x.id === S.detailId);
  const el = $('#detail');
  if (!a) { el.innerHTML = emptyBox('App não encontrado.'); return; }
  const p = S.progress[a.id];
  const busy = p && !['done'].includes(p.step) && !p.error;
  const saved = S.saved.includes(a.id);
  const installed = isInstalled(a);
  const vt = a.virustotal;
  const vtText = vt?.checked && vt.known ? `${vt.malicious} de ${vt.malicious + vt.suspicious + vt.harmless + vt.undetected} antivírus acusaram` : 'Abrir relatório completo';
  const isCommand = a.install?.type === 'command';
  let mainBtn;
  if (a.id === 'leve') mainBtn = `<button class="btn ghost" disabled>${icon('check')}Você já está usando</button>`;
  else if (isCommand) mainBtn = `<button class="btn primary big" data-run="0">${icon('play')}${installed ? 'Rodar de novo' : 'Instalar com o comando oficial'}</button>`;
  else if (!a.latest) mainBtn = `<button class="btn ghost" disabled>Em breve</button>`;
  else if (p && p.step === 'uninstall') mainBtn = `<button class="btn ghost" disabled>Desinstalando…</button>`;
  else if (busy) mainBtn = `<button class="btn primary" disabled>Instalando…</button>`;
  else if (installed && isRunning(a)) mainBtn = `<button class="btn ghost big in-use" id="openBtn" title="Já está aberto. Clique para trazer para a frente.">${icon('check')}Em uso</button>`;
  else if (installed) mainBtn = `<button class="btn primary big" id="openBtn">${icon('play')}Iniciar</button>`;
  else mainBtn = `<button class="btn primary big" id="installBtn">${icon('download')}Instalar${a.latest.size ? ` · ${fmtBytes(a.latest.size)}` : ''}</button>`;

  el.innerHTML = `
    <div class="card detail-head">
      ${appIcon(a, 'xl')}
      <div class="detail-title">
        <h1>${esc(a.name)}</h1>
        <p class="muted">${esc(a.developer || '')}${a.category ? ` · ${esc(catName(a.category))}` : ''}${installed ? ' · <strong>Instalado</strong>' : ''}</p>
        <div class="seal-row">${seals(a)}</div>
      </div>
      <div class="detail-actions">
        ${mainBtn}
        <div class="detail-sub-actions">
          <button class="btn outline icon-only" id="saveBtn" title="${saved ? 'Remover dos salvos' : 'Salvar para depois'}">${icon(saved ? 'bookmarkFill' : 'bookmark')}</button>
          ${installed && a.id !== 'leve' && !isCommand
            ? `<button class="btn outline" id="shortcutBtn" title="Criar atalho na área de trabalho">${icon('desktop')}Atalho</button>`
            : `<button class="btn outline" id="waveBtn" title="Salvar um atalho .wave deste app">${icon('link')}Atalho .wave</button>`}
          ${installed && a.id !== 'leve' && !isCommand && !busy ? `<button class="btn danger-outline" id="uninstallBtn" title="Desinstalar e apagar as sobras">${icon('uninstall')}Desinstalar</button>` : ''}
        </div>
        ${installed && a.latest && a.id !== 'leve' && !busy && !isCommand ? '<button class="link small-link" id="reinstallBtn">Instalar de novo</button>' : ''}
      </div>
    </div>
    ${p && p.step !== 'uninstall' ? `<div class="card">${progressHtml(p)}</div>` : ''}
    ${isCommand ? `<div class="card cmd-card">
      <div class="card-head"><h2>${icon('code')} Instalação por comando oficial</h2><span class="badge soft">PowerShell · sem administrador</span></div>
      <p class="muted cmd-intro">Esse app não tem instalador comum. A instalação oficial é este comando, que baixa o script direto do GitHub de ${esc(String(a.repo).split('/')[0])}. O Leve abre uma janela do PowerShell para você acompanhar.</p>
      ${a.install.steps.map((s, i) => `<div class="cmd-step">
        <div class="cmd-label"><span class="cmd-num">${i + 1}</span>${esc(s.label)}</div>
        <div class="cmd-row"><code>${esc(s.command)}</code>
          <button class="btn outline" data-copy="${i}">Copiar</button>
          <button class="btn primary" data-run="${i}">${icon('play')}Executar</button></div>
      </div>`).join('')}
      ${a.install.note ? `<p class="muted cmd-note">${esc(a.install.note)}</p>` : ''}
    </div>` : ''}
    <div class="stat-strip card">
      <div><span>Downloads</span><strong>${fmtCount(a.stats?.downloads)}</strong></div>
      <div><span>Joinhas</span><strong>${icon('like')} ${fmtCount(a.stats?.likes)}</strong></div>
      <div><span>Versão</span><strong>${esc(a.latest?.version || '—')}</strong></div>
      <div><span>Tamanho</span><strong>${a.latest?.size ? fmtBytes(a.latest.size) : '—'}</strong></div>
      <div><span>Licença</span><strong>${esc(a.repoInfo?.license || a.license || '—')}</strong></div>
      <div><span>Estrelas</span><strong>${icon('star')} ${fmtCount(a.repoInfo?.stars)}</strong></div>
    </div>
    <div class="detail-cols">
      <div class="card">
        <div class="card-head"><h2>Sobre</h2></div>
        <p class="detail-desc">${esc(a.longDescription || a.description)}</p>
        ${(a.tags || []).length ? `<div class="tag-row">${a.tags.map((t) => `<span class="badge soft">${esc(t)}</span>`).join('')}</div>` : ''}
        ${(a.screenshots || []).length ? `<div class="shots">${a.screenshots.map((s) => `<img src="${esc(s)}" alt="" referrerpolicy="no-referrer" />`).join('')}</div>` : ''}
      </div>
      <div class="card security">
        <div class="card-head"><h2>${icon('shieldFill')} Segurança</h2></div>
        <div class="sec-row"><span>Repositório</span>${a.repo ? `<button class="link" data-url="https://github.com/${esc(a.repo)}">github.com/${esc(a.repo)}</button>` : '<em>Não informado</em>'}</div>
        <div class="sec-row"><span>Código</span><strong>${a.openSource ? 'Aberto: qualquer um pode ler' : 'Fechado: o código não é público'}</strong></div>
        <div class="sec-row"><span>Aprovação</span><strong>${a.badges?.official ? 'App oficial do Leve' : a.badges?.verified ? 'Testado e aprovado na loja' : 'Da comunidade, ainda sem teste do dono da loja'}</strong></div>
        <div class="sec-row"><span>VirusTotal</span>${vt?.link ? `<button class="link" data-url="${esc(vt.link)}">${esc(vtText)}</button>` : '<em>Sem relatório</em>'}</div>
        <div class="sec-row"><span>${isCommand ? 'Comando' : 'Windows Defender'}</span><strong>${isCommand ? 'Só roda scripts do GitHub oficial do app, numa janela visível e sem administrador' : 'Analisa o arquivo antes de instalar'}</strong></div>
        <div class="sec-row"><span>Arquivo</span><strong>${esc(a.latest?.assetName || '—')}${a.latest?.published ? ` · ${fmtDate(a.latest.published)}` : ''}</strong></div>
        <div class="sec-row hash"><span>Impressão digital</span><code title="O Leve confere se o arquivo baixado é idêntico a este">${esc(a.latest?.sha256 || '—')}</code></div>
      </div>
    </div>
    <div class="card link-card">
      ${a.repo ? `<button class="btn outline" data-url="https://github.com/${esc(a.repo)}">${icon('code')}Ver no GitHub</button>` : ''}
      ${a.homepage && a.homepage !== `https://github.com/${a.repo}` ? `<button class="btn outline" data-url="${esc(a.homepage)}">${icon('link')}Site oficial</button>` : ''}
      ${a.issueUrl ? `<button class="btn outline" data-url="${esc(a.issueUrl)}">${icon('like')}Dar joinha no GitHub</button>` : ''}
      ${a.repo ? `<button class="btn ghost" data-url="https://github.com/${esc(a.repo)}/issues">${icon('bug')}Relatar problema</button>` : ''}
    </div>`;
  wireImages(el);
  $$('[data-url]', el).forEach((b) => b.addEventListener('click', () => leve.openExternal(b.dataset.url)));
  $('#saveBtn').addEventListener('click', async () => {
    const r = await leve.store.toggleSaved(a.id);
    if (r.ok) { S.saved = r.data; toast(S.saved.includes(a.id) ? `${a.name} foi salvo` : `${a.name} saiu dos salvos`); renderDetail(); renderSaved(); }
  });
  $('#waveBtn')?.addEventListener('click', async () => {
    const r = await leve.store.saveWave(a.id);
    if (!r.ok) toast(r.error, 'err'); else if (!r.data.canceled) toast('Atalho .wave salvo');
  });
  $('#shortcutBtn')?.addEventListener('click', async () => {
    const r = await leve.store.shortcut(a.id);
    if (r.ok) toast(`Atalho do ${a.name} criado na área de trabalho`); else toast(r.error, 'err');
  });
  $('#openBtn')?.addEventListener('click', () => launch(a));
  $('#uninstallBtn')?.addEventListener('click', () => uninstallApp(a));
  $$('[data-copy]', el).forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(a.install.steps[Number(b.dataset.copy)].command); toast('Comando copiado'); } catch { toast('Não consegui copiar', 'err'); }
  }));
  $$('[data-run]', el).forEach((b) => b.addEventListener('click', async () => {
    const step = a.install.steps[Number(b.dataset.run)];
    const ok = await confirmSheet({ title: `${step.label}?`, text: `Vai abrir o PowerShell com o comando oficial do ${a.name}, baixado do GitHub dele. Acompanhe pela janela que abrir.`, ok: 'Executar', img: BUNDLED_ICONS[a.id] || a.icon || a.iconFallback || 'logo.png' });
    if (!ok) return;
    const r = await leve.store.runCommand(a.id, Number(b.dataset.run));
    if (r.ok) { toast('Janela do PowerShell aberta'); setTimeout(refreshInstalled, 20000); } else toast(r.error, 'err');
  }));
  const ib = $('#installBtn') || $('#reinstallBtn');
  if (ib) ib.addEventListener('click', async () => {
    const ok = await confirmSheet({ title: `Instalar ${a.name}?`, text: 'O Leve baixa do GitHub, confere se o arquivo é idêntico ao aprovado, passa o Windows Defender e depois abre o instalador oficial.', ok: 'Instalar', img: BUNDLED_ICONS[a.id] || a.icon || a.iconFallback || 'logo.png' });
    if (!ok) return;
    S.progress[a.id] = { step: 'download', percent: 0 };
    renderDetail();
    const r = await leve.store.install(a.id);
    if (!r.ok) { S.progress[a.id] = { ...(S.progress[a.id] || {}), error: r.error }; toast(r.error, 'err'); }
    else toast(r.data.silent ? `${a.name} instalado` : `Instalador do ${a.name} aberto. Termine a instalação nele.`);
    if (current === 'detail' && S.detailId === a.id) renderDetail();
    // Fica conferindo até o Windows mostrar o app instalado; aí o botão vira "Iniciar".
    if (r.ok) waitInstalled(a);
  });
}
leve.store.onProgress((p) => {
  S.progress[p.id] = { ...p };
  if (current === 'detail' && S.detailId === p.id) {
    const box = $('.install-steps');
    if (box) box.outerHTML = progressHtml(S.progress[p.id]); else renderDetail();
  }
});

// ---------- Enviar ----------
$('#submitBtn').addEventListener('click', () => leve.openExternal(SUBMIT_URL));

// ---------- Avisos ----------
function renderNotices() {
  const unread = S.notices.filter((n) => n.unread);
  $('#bellDot').classList.toggle('hidden', !unread.length);
  if (current !== 'notices') return;
  $('#noticeList').innerHTML = S.notices.length ? S.notices.map((n) => `
    <div class="card notice${n.unread ? ' unread' : ''}">
      <div class="notice-icon">${icon('bell')}</div>
      <div class="notice-main"><div class="notice-top"><strong>${esc(n.title)}</strong><span class="muted">${fmtDate(n.date)}</span></div><p>${esc(n.text)}</p>
      ${n.link ? `<button class="btn outline" data-url="${esc(n.link)}">${icon('link')}Saiba mais</button>` : ''}</div>
    </div>`).join('') : emptyBox('Nenhum aviso por enquanto.');
  $$('#noticeList [data-url]').forEach((b) => b.addEventListener('click', () => leve.openExternal(b.dataset.url)));
  if (unread.length) { leve.notices.read(unread.map((n) => n.id)); setTimeout(() => { S.notices.forEach((n) => (n.unread = false)); $('#bellDot').classList.add('hidden'); }, 1500); }
}
$('#bellBtn').addEventListener('click', () => go('notices'));
leve.notices.on((items) => { S.notices = items; renderNotices(); });

// ---------- Configurações ----------
function applyWindowStyle(style) {
  document.body.classList.toggle('controls-windows', style === 'windows');
  $$('#winStyle button').forEach((b) => b.classList.toggle('on', b.dataset.style === (style || 'mac')));
}
$$('#winStyle button').forEach((b) => b.addEventListener('click', async () => {
  applyWindowStyle(b.dataset.style);
  await savePref({ windowStyle: b.dataset.style });
}));
const MAX_ICON = '<svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" /></svg>';
const RESTORE_ICON = '<svg viewBox="0 0 10 10"><rect x="1.5" y="3" width="5.5" height="5.5" rx="1.2" /><path d="M3.5 3V2.6c0-.6.5-1.1 1.1-1.1h3.3c.6 0 1.1.5 1.1 1.1v3.3c0 .6-.5 1.1-1.1 1.1H7" /></svg>';
leve.window.onState((s) => { $('#winMax').innerHTML = s.maximized ? RESTORE_ICON : MAX_ICON; $('#winMax').title = s.maximized ? 'Restaurar' : 'Maximizar'; });

// Tema: guarda também no navegador interno para o theme-boot.js aplicar antes da janela aparecer.
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(theme) {
  theme = theme || 'light';
  localStorage.setItem('leve.theme', theme);
  const dark = theme === 'dark' || theme === 'neon' || (theme === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (theme === 'neon') document.documentElement.dataset.skin = 'neon'; else delete document.documentElement.dataset.skin;
  $$('#themeSel button').forEach((b) => b.classList.toggle('on', b.dataset.themeOpt === theme));
}
darkQuery.addEventListener('change', () => { if ((S.prefs.theme || 'light') === 'system') applyTheme('system'); });
$$('#themeSel button').forEach((b) => b.addEventListener('click', async () => {
  applyTheme(b.dataset.themeOpt);
  await savePref({ theme: b.dataset.themeOpt });
}));

function applyLoaderColor(mode) {
  mode = mode || 'leve';
  localStorage.setItem('leve.loaderColor', mode);
  $$('#loaderSel button').forEach((b) => b.classList.toggle('on', b.dataset.loaderOpt === mode));
}
$$('#loaderSel button').forEach((b) => b.addEventListener('click', async () => {
  applyLoaderColor(b.dataset.loaderOpt);
  await savePref({ loaderColor: b.dataset.loaderOpt }, 'A cor nova aparece na próxima vez que o Leve abrir');
}));
if (window.__leveLoaderMono) $('#aiLoader').classList.add('mono');

// ---------- Datas especiais (Natal e Ano Novo) ----------
// Natal: 1 a 26/12. Ano Novo: 27/12 a 2/1. Luzinhas, neve, gorro no logo e um cartão no Início.
const SEASON_ART = {
  christmas: '<svg viewBox="0 0 40 40"><path d="M20 4 L29 16 H24 L32 26 H25 L33 34 H7 L15 26 H8 L16 16 H11 Z" fill="#bbf7d0"/><rect x="17.5" y="34" width="5" height="4" rx="1" fill="#fde68a"/><circle cx="20" cy="5" r="2.6" fill="#fde047"/><circle cx="16" cy="21" r="1.6" fill="#fca5a5"/><circle cx="24" cy="29" r="1.6" fill="#fca5a5"/><circle cx="21" cy="14" r="1.3" fill="#fff"/></svg>',
  newyear: '<svg viewBox="0 0 40 40" fill="none" stroke-linecap="round"><g stroke="#fde68a" stroke-width="2"><path d="M20 4v7M20 29v7M4 20h7M29 20h7M8.7 8.7l4.9 4.9M26.4 26.4l4.9 4.9M8.7 31.3l4.9-4.9M26.4 13.6l4.9-4.9"/></g><circle cx="20" cy="20" r="3.5" fill="#facc15"/></svg>'
};
function seasonFor(d) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 12 && day <= 26) return 'christmas';
  if ((m === 12 && day >= 27) || (m === 1 && day <= 2)) return 'newyear';
  return '';
}
let seasonPreview = '';
let seasonPreviewTimer = 0;
let seasonBuilt = false;
function buildSeason() {
  if (seasonBuilt) return;
  seasonBuilt = true;
  // Varal: uma lâmpada a cada 40 px, num fio com curvinhas (sobra fio para janelas bem largas).
  const n = 80;
  let wire = 'M0,1';
  for (let i = 0; i < n; i++) wire += ` Q${i * 40 + 20},9 ${i * 40 + 40},1`;
  $('#seasonGarland').innerHTML = `<svg width="${n * 40}" height="9" viewBox="0 0 ${n * 40} 9"><path d="${wire}"/></svg>` +
    Array.from({ length: n }, (_, i) => `<i style="left:${i * 40 + 20}px"></i>`).join('');
  $('#seasonSnow').innerHTML = Array.from({ length: 18 }, (_, i) => {
    const size = 3 + (i * 7) % 4;
    return `<i style="left:${(i * 53) % 100}%;width:${size}px;height:${size}px;animation-duration:${11 + (i * 5) % 8}s;animation-delay:-${(i * 2.3) % 14}s"></i>`;
  }).join('');
}
function applySeason() {
  const now = new Date();
  const off = (S.prefs && S.prefs.season === 'off') || localStorage.getItem('leve.season') === 'off';
  const s = seasonPreview || (off ? '' : seasonFor(now));
  const root = document.documentElement;
  if ((root.dataset.season || '') !== s) { if (s) root.dataset.season = s; else delete root.dataset.season; }
  if (!s) return;
  buildSeason();
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  root.classList.toggle('season-banner-off', !seasonPreview && localStorage.getItem('leve.seasonBannerOff') === s + year);
  $('#seasonArt').innerHTML = SEASON_ART[s];
  if (s === 'christmas') {
    $('#seasonTitle').textContent = t('Boas festas!');
    $('#seasonText').textContent = t('O Leve entrou no clima de Natal. Que o seu fim de ano seja leve.');
  } else if (now.getMonth() === 0) {
    $('#seasonTitle').textContent = t('Feliz {1}!', year);
    $('#seasonText').textContent = t('Que o ano novo seja leve.');
  } else {
    const ms = new Date(year, 0, 1) - now;
    const days = Math.ceil(ms / 86400000);
    $('#seasonTitle').textContent = t('Feliz Ano Novo!');
    $('#seasonText').textContent = days > 1
      ? t('Faltam {1} dias para {2}.', days, year)
      : t('Falta pouco para {1}: {2}.', year, `${Math.floor(ms / 3600000)} h ${Math.floor(ms / 60000) % 60} min`);
  }
}
$('#seasonClose').addEventListener('click', () => {
  const now = new Date();
  const s = document.documentElement.dataset.season;
  localStorage.setItem('leve.seasonBannerOff', s + (now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear()));
  document.documentElement.classList.add('season-banner-off');
});
function previewSeason(k) {
  seasonPreview = k;
  clearTimeout(seasonPreviewTimer);
  seasonPreviewTimer = setTimeout(() => { seasonPreview = ''; applySeason(); }, 15000);
  applySeason();
}
$('#seasonOff').addEventListener('click', async () => {
  localStorage.setItem('leve.season', 'off');
  seasonPreview = '';
  await savePref({ season: 'off' }, t('Datas especiais desligadas'));
  applySeason();
});
$('#seasonXmas').addEventListener('click', () => previewSeason('christmas'));
$('#seasonNewYear').addEventListener('click', () => previewSeason('newyear'));
$('#setSeason').addEventListener('change', async (e) => {
  const v = e.target.checked ? 'auto' : 'off';
  localStorage.setItem('leve.season', v);
  await savePref({ season: v }, e.target.checked ? t('Datas especiais ligadas') : t('Datas especiais desligadas'));
  applySeason();
});
setInterval(applySeason, 30000);

// Idioma: bandeirinhas (só os idiomas 100% traduzidos).
function paintLangs() {
  const cur = S.prefs.lang || 'auto';
  const sys = I18N.pick('auto');
  $('#langFlags').innerHTML = `<button class="flag${cur === 'auto' ? ' active' : ''}" data-lang="auto"><span class="fl">${I18N.flags[(I18N.langs().find((l) => l.id === sys) || {}).flag] || ''}</span><span>${t('Automático')}</span></button>` +
    I18N.langs().map((l) => `<button class="flag${cur === l.id ? ' active' : ''}" data-lang="${l.id}"><span class="fl">${I18N.flags[l.flag]}</span><span data-no-i18n>${l.name}</span></button>`).join('');
}
$('#langFlags').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-lang]');
  if (!b) return;
  await savePref({ lang: b.dataset.lang });
  I18N.apply(S.prefs.lang);
  paintLangs();
  applySeason();
});
async function renderSettings() {
  paintLangs();
  applyWindowStyle(S.prefs.windowStyle);
  applyTheme(S.prefs.theme);
  applyLoaderColor(S.prefs.loaderColor);
  $('#setSeason').checked = S.prefs.season !== 'off';
  $('#setNotify').checked = !!S.prefs.notify;
  $('#setTray').checked = !!S.prefs.tray;
  const r = await leve.settings.get();
  if (r.ok) $('#setAutostart').checked = r.data.autostart;
}
async function savePref(patch, msg) {
  const r = await leve.store.setPrefs(patch);
  if (r.ok) { S.prefs = r.data; if (msg) toast(msg); } else toast(r.error, 'err');
}
$('#setNotify').addEventListener('change', (e) => savePref({ notify: e.target.checked }, e.target.checked ? 'Notificações ligadas' : 'Notificações desligadas'));
$('#setTray').addEventListener('change', (e) => savePref({ tray: e.target.checked }, e.target.checked ? 'O Leve vai continuar perto do relógio ao fechar' : 'Fechar a janela agora encerra o Leve'));
$('#setAutostart').addEventListener('change', async (e) => {
  const want = e.target.checked;
  e.target.parentElement.classList.add('busy');
  const r = await leve.settings.autostart(want);
  e.target.parentElement.classList.remove('busy');
  if (r.ok) { e.target.checked = r.data; toast(r.data ? 'O Leve vai abrir com o Windows' : 'O Leve não abre mais com o Windows'); } else { e.target.checked = !want; toast(r.error, 'err'); }
});
$('#settingsInterests').addEventListener('click', () => openOnboarding(1));
$('#editInterests').addEventListener('click', () => openOnboarding(1));

// ---------- Primeira abertura ----------
let obStep = 0;
let obOnlyInterests = false;
function openOnboarding(start = 0) {
  obOnlyInterests = start === 1;
  const chosen = new Set(S.prefs.interests || []);
  $('#interestGrid').innerHTML = INTERESTS.map((x) => `<button class="interest${chosen.has(x.id) ? ' on' : ''}" data-id="${x.id}">${icon(x.icon)}<span>${esc(x.name)}</span></button>`).join('');
  $$('#interestGrid .interest').forEach((b) => b.addEventListener('click', () => b.classList.toggle('on')));
  showObStep(start);
  $('#onboard').classList.remove('hidden');
}
function showObStep(n) {
  obStep = n;
  $$('.onboard-step').forEach((s) => s.classList.toggle('hidden', Number(s.dataset.step) !== n));
  $$('.onboard-dots span').forEach((d, i) => d.classList.toggle('on', i === n));
  $('#obNext').textContent = n === 0 ? 'Começar' : (obOnlyInterests || n === 2) ? 'Concluir' : 'Continuar';
}
$('#obNext').addEventListener('click', async () => {
  const interests = $$('#interestGrid .interest.on').map((b) => b.dataset.id);
  if (obStep === 1 && obOnlyInterests) {
    await savePref({ interests }, 'Interesses salvos');
    $('#onboard').classList.add('hidden');
    renderHome();
    return;
  }
  if (obStep < 2) { showObStep(obStep + 1); return; }
  $('#onboard').classList.add('hidden');
  await savePref({ interests, notify: $('#obNotify').checked, tray: $('#obTray').checked, onboarded: true });
  if ($('#obAutostart').checked) {
    const r = await leve.settings.autostart(true);
    if (!r.ok) toast(r.error, 'err');
  }
  toast('Tudo pronto!');
  renderHome();
});

// ---------- Dados ----------
async function loadCatalog(force, mode) {
  if (S.catalog && !force) return;
  const r = await leve.store.catalog(mode);
  if (r.ok) S.catalog = r.data; else toast('Não consegui carregar a loja.', 'err');
}
// Atualiza a lista pelo GitHub em segundo plano e redesenha a tela atual.
async function refreshCatalogOnline() {
  const r = await leve.store.catalog('online');
  if (!r.ok) return;
  S.catalog = r.data;
  if (pageHooks[current] && ['home', 'explore', 'saved', 'detail'].includes(current)) {
    if (current === 'home' && $('#homeSearch').value) runSearch($('#homeSearch').value);
    else ({ home: renderHome, explore: renderExplore, saved: renderSaved, detail: renderDetail })[current]();
  }
}
// Depois de instalar, confere a cada 3 s (por até 10 min) se o app já aparece como instalado.
function waitInstalled(a) {
  const t0 = Date.now();
  const tick = async () => {
    await refreshInstalled();
    if (isInstalled(a)) { delete S.progress[a.id]; toast(`${a.name} pronto. É só clicar em Iniciar.`); rerender(); return; }
    if (Date.now() - t0 < 10 * 60000) setTimeout(tick, 3000);
  };
  tick();
}
function rerender() {
  if (current === 'home' && !$('#homeSearch').value) renderHome();
  if (current === 'explore') renderExplore();
  if (current === 'library') renderLibrary();
  if (current === 'saved') renderSaved();
  if (current === 'detail') renderDetail();
}
// Programas abertos (para "Em uso"). Só redesenha se mudou alguma coisa que a loja mostra.
async function refreshRunning() {
  const r = await leve.store.running();
  if (!r.ok) return;
  const before = S.catalog ? S.catalog.apps.map((a) => isRunning(a)).join() : '';
  S.running = r.data;
  const after = S.catalog ? S.catalog.apps.map((a) => isRunning(a)).join() : '';
  if (before !== after) rerender();
}
// Enquanto a loja estiver na tela, confere sozinha: abertos a cada 4 s, instalados a cada 12 s.
let liveTick = 0;
setInterval(() => {
  if (document.hidden || !['home', 'explore', 'library', 'saved', 'detail'].includes(current)) return;
  refreshRunning();
  if (++liveTick % 3 === 0) refreshInstalled();
}, 4000);
async function refreshInstalled() {
  const r = await leve.store.installed();
  if (r.ok) {
    const changed = JSON.stringify(r.data) !== JSON.stringify(S.installed);
    S.installed = r.data;
    if (!changed) return;
    const n = S.catalog ? S.catalog.apps.filter((a) => isInstalled(a)).length : 0;
    $('#countLibrary').textContent = n ? String(n) : '';
    if (current === 'home') renderHome();
    if (current === 'explore') renderExplore();
    if (current === 'library') renderLibrary();
    if (current === 'detail') renderDetail();
  }
}

pageHooks.home = async (force) => { await loadCatalog(force); renderHome(); };
pageHooks.explore = async (force) => { await loadCatalog(force); renderExplore(); };
pageHooks.saved = async () => { await loadCatalog(); renderSaved(); };
pageHooks.library = async (force) => { await loadCatalog(); if (force || !S.installed.length) await refreshInstalled(); renderLibrary(); };
pageHooks.detail = async () => { await loadCatalog(); renderDetail(); };
pageHooks.notices = async () => { const r = await leve.notices.list(); if (r.ok) S.notices = r.data; renderNotices(); };
pageHooks.settings = async () => { renderSettings(); };
pageHooks.submit = async () => {};

leve.store.onOpenApp((id) => { $('#splash').classList.add('gone'); openDetail(id, 'home'); });
leve.onOpenPage((page) => go(page));
leve.onToast((text) => toast(text));

// Chamado pelo app.js quando a janela termina de abrir.
window.startStore = async () => {
  const started = Date.now();
  const text = $('#splashText');
  text.textContent = 'Buscando apps…';
  const [prefs, saved] = await Promise.all([leve.store.prefs(), leve.store.saved()]);
  S.prefs = prefs.ok ? prefs.data : {};
  S.saved = saved.ok ? saved.data : [];
  I18N.apply(S.prefs.lang || 'auto'); // idioma
  applyWindowStyle(S.prefs.windowStyle);
  applyTheme(S.prefs.theme);
  applyLoaderColor(S.prefs.loaderColor);
  localStorage.setItem('leve.season', S.prefs.season === 'off' ? 'off' : 'auto');
  applySeason();
  await loadCatalog(false, 'fast');
  text.textContent = 'Quase lá…';
  refreshInstalled();
  refreshRunning();
  refreshCatalogOnline();
  leve.notices.list().then((r) => { if (r.ok) { S.notices = r.data; renderNotices(); } });
  // Tempo mínimo da animação, para não piscar.
  await new Promise((r) => setTimeout(r, Math.max(0, 1400 - (Date.now() - started))));
  if (current === 'home') go('home');
  $('#countSaved').textContent = S.saved.length ? String(S.saved.length) : '';
  $('#splash').classList.add('gone');
  if (!S.prefs.onboarded) setTimeout(() => openOnboarding(0), 450);
};
