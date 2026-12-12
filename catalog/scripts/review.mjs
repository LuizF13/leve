// Robô da loja do Leve.
//   node review.mjs check    → confere um envio (issue com etiqueta "envio") e comenta o resultado
//   node review.mjs approve  → quando o dono do repositório põe a etiqueta "aprovado", coloca o app na loja
// Roda no GitHub Actions; lê o evento em GITHUB_EVENT_PATH.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = path.join(here, '..', 'catalog.json');
const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.GITHUB_TOKEN;
const VT_KEY = process.env.VT_API_KEY || '';
const mode = process.argv[2];
const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
const issue = event.issue;

const api = async (url, opts = {}) => {
  const res = await fetch(`https://api.github.com${url}`, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${TOKEN}`, 'User-Agent': 'leve-loja', 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  if (res.status === 204) return true;
  if (res.status === 404) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${body?.message || url}`);
  return body;
};
const comment = (text) => api(`/repos/${REPO}/issues/${issue.number}/comments`, { method: 'POST', body: JSON.stringify({ body: text }) });
const addLabels = (labels) => api(`/repos/${REPO}/issues/${issue.number}/labels`, { method: 'POST', body: JSON.stringify({ labels }) });
const removeLabel = (l) => api(`/repos/${REPO}/issues/${issue.number}/labels/${encodeURIComponent(l)}`, { method: 'DELETE' }).catch(() => null);

// Lê os campos do formulário (cada campo vira "### Título" seguido do valor).
function parseForm(body) {
  const out = {};
  const parts = String(body || '').split(/^### /m).slice(1);
  for (const p of parts) {
    const [title, ...rest] = p.split('\n');
    const value = rest.join('\n').trim();
    out[title.trim()] = value === '_No response_' ? '' : value;
  }
  return {
    name: out['Nome do app'] || '',
    repoUrl: out['Repositório no GitHub'] || '',
    category: out['Categoria'] || '',
    summary: out['Resumo (uma frase)'] || '',
    description: out['Descrição completa'] || '',
    icon: out['Link do ícone (PNG quadrado, 256×256 ou maior)'] || '',
    screenshots: (out['Links de prints da tela (um por linha, até 5)'] || '').split('\n').map((s) => s.trim()).filter((s) => /^https:\/\//.test(s)).slice(0, 5),
    asset: out['Nome do instalador no Release (pode usar * como coringa)'] || '',
    openSource: /^Sim/i.test(out['O código é aberto?'] || ''),
    tags: (out['Palavras-chave (separadas por vírgula)'] || '').split(',').map((s) => s.trim()).filter(Boolean)
  };
}

const CATEGORY_IDS = { 'Ilha dinâmica': 'ilha', 'Barra de tarefas': 'barra', 'Papéis de parede': 'wallpapers', 'Personalização': 'personalizacao', 'Otimização': 'otimizacao', 'Produtividade': 'produtividade', 'Áudio e música': 'audio' };
const globToRegex = (g) => '^' + g.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$';

async function sha256Of(url) {
  const res = await fetch(url, { redirect: 'follow' });
  const hash = createHash('sha256');
  for await (const chunk of res.body) hash.update(chunk);
  return hash.digest('hex');
}

// Cria as etiquetas da loja na primeira vez (se já existirem, o GitHub só recusa e seguimos).
async function ensureLabels() {
  const labels = [
    { name: 'envio', color: '0a0a0a', description: 'App enviado para a loja do Leve' },
    { name: 'aprovado', color: '16a34a', description: 'Dono da loja aprovou: o app entra no Leve' },
    { name: 'verificacao-ok', color: 'e5e5e5', description: 'Passou na verificação automática' },
    { name: 'verificacao-falhou', color: 'e7000b', description: 'Não passou na verificação automática' },
    { name: 'na-loja', color: '2563eb', description: 'Já está na loja do Leve' }
  ];
  for (const l of labels) await api(`/repos/${REPO}/labels`, { method: 'POST', body: JSON.stringify(l) }).catch(() => null);
}

async function check() {
  await ensureLabels();
  await addLabels(['envio']);
  const f = parseForm(issue.body);
  const submitter = issue.user.login;
  const results = [];
  const ok = (pass, text) => { results.push({ pass, text }); return pass; };

  const m = f.repoUrl.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#]|$)/i);
  let repo = null;
  if (ok(!!m, 'Link do repositório válido')) repo = await api(`/repos/${m[1]}/${m[2]}`);
  if (m) ok(!!repo, 'Repositório existe e é público');

  // Identidade: o repositório precisa ser de quem enviou.
  if (repo) {
    ok(!repo.fork, 'Não é cópia (fork) de outro repositório');
    let owns = repo.owner.login.toLowerCase() === submitter.toLowerCase();
    if (!owns && repo.owner.type === 'Organization') owns = (await api(`/orgs/${repo.owner.login}/public_members/${submitter}`)) === true;
    ok(owns, owns ? `Repositório pertence a @${submitter}` : `O repositório é de @${repo.owner.login}, não de quem enviou (@${submitter}). Envie pela conta dona do repositório.`);
  }

  // Conta de verdade, não robô recém-criado.
  const user = await api(`/users/${submitter}`);
  const ageDays = user ? (Date.now() - new Date(user.created_at)) / 86400000 : 0;
  ok(user && user.type === 'User', 'Conta de pessoa (não é robô)');
  ok(ageDays >= 30, `Conta com mais de 30 dias (tem ${Math.floor(ageDays)})`);

  // Instalador publicado.
  let latest = null;
  if (repo && f.asset) {
    const releases = (await api(`/repos/${repo.full_name}/releases?per_page=10`)) || [];
    const re = new RegExp(globToRegex(f.asset), 'i');
    for (const rel of releases.filter((r) => !r.draft && !r.prerelease)) {
      const a = rel.assets.find((x) => re.test(x.name));
      if (a) { latest = { rel, a }; break; }
    }
    ok(!!latest, latest ? `Instalador encontrado: \`${latest.a.name}\` (versão ${latest.rel.tag_name})` : `Nenhum Release com arquivo parecido com \`${f.asset}\``);
    if (latest) ok(/\.(exe|msi|msix|msixbundle|appinstaller)$/i.test(latest.a.name), 'Tipo de instalador aceito');
  }

  // Ícone abre.
  let iconOk = false;
  try { const r = await fetch(f.icon, { method: 'GET' }); iconOk = r.ok && /^image\//.test(r.headers.get('content-type') || ''); } catch { /* falhou */ }
  ok(iconOk, 'Ícone abre e é uma imagem');

  // Antivírus.
  let vtLine = 'VirusTotal: chave não configurada; o relatório fica disponível pelo link.';
  let sha = '';
  if (latest) {
    sha = latest.a.digest?.startsWith('sha256:') ? latest.a.digest.slice(7) : await sha256Of(latest.a.browser_download_url);
    vtLine = `VirusTotal: https://www.virustotal.com/gui/file/${sha}`;
    if (VT_KEY) {
      const r = await fetch(`https://www.virustotal.com/api/v3/files/${sha}`, { headers: { 'x-apikey': VT_KEY } });
      if (r.ok) {
        const s = (await r.json()).data.attributes.last_analysis_stats;
        ok(s.malicious === 0, `VirusTotal: ${s.malicious} antivírus acusaram (${s.suspicious} suspeitos)`);
      } else {
        results.push({ pass: null, text: 'VirusTotal ainda não conhece esse arquivo: análise manual necessária' });
      }
    }
  }

  const failed = results.filter((r) => r.pass === false);
  const table = results.map((r) => `| ${r.pass === true ? '✅' : r.pass === false ? '❌' : '⚠️'} | ${r.text} |`).join('\n');
  await comment(`## Verificação automática\n\n| | Item |\n|---|---|\n${table}\n\n${vtLine}${sha ? `\n\nSHA-256: \`${sha}\`` : ''}\n\n${failed.length ? '**Envio recusado.** Corrija os itens com ❌ e edite este envio para verificar de novo.' : '**Tudo certo.** Agora o app passa pela análise do dono da loja. Quando receber a etiqueta `aprovado`, ele entra no Leve.'}`);
  await removeLabel(failed.length ? 'verificacao-ok' : 'verificacao-falhou');
  await addLabels([failed.length ? 'verificacao-falhou' : 'verificacao-ok']);
}

async function approve() {
  const owner = REPO.split('/')[0].toLowerCase();
  if (event.sender.login.toLowerCase() !== owner) { console.log('Só o dono da loja aprova.'); return; }
  if (!issue.labels.some((l) => l.name === 'verificacao-ok')) { await comment('Esse envio ainda não passou na verificação automática.'); return; }
  const f = parseForm(issue.body);
  const m = f.repoUrl.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#]|$)/i);
  const catalog = JSON.parse(await readFile(CATALOG, 'utf8'));
  const id = (m[2] || f.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const entry = {
    id,
    name: f.name,
    developer: issue.user.login,
    repo: `${m[1]}/${m[2]}`,
    homepage: `https://github.com/${m[1]}/${m[2]}`,
    description: f.summary,
    longDescription: f.description,
    category: CATEGORY_IDS[f.category] || 'personalizacao',
    tags: f.tags,
    icon: f.icon,
    screenshots: f.screenshots,
    openSource: f.openSource,
    license: null,
    badges: { official: false, verified: true },
    assetPattern: globToRegex(f.asset),
    detect: '^' + f.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    issue: issue.number
  };
  const i = catalog.apps.findIndex((a) => a.id === id || a.issue === issue.number);
  if (i >= 0) catalog.apps[i] = { ...catalog.apps[i], ...entry }; else catalog.apps.push(entry);
  await writeFile(CATALOG, JSON.stringify(catalog, null, 2) + '\n');
  await addLabels(['na-loja']);
  await comment(`🎉 **${f.name} entrou na loja do Leve!** Em alguns minutos aparece para todo mundo.\n\nQuem gostar pode dar 👍 neste envio: os joinhas aparecem na página do app.`);
}

if (mode === 'check') await check();
else if (mode === 'approve') await approve();
