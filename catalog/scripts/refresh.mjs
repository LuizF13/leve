// Atualiza catalog/catalog.json com dados reais do GitHub:
// última versão, arquivo de instalação, tamanho, impressão digital SHA-256,
// total de downloads, joinhas (👍 no envio do app) e relatório do VirusTotal.
// Roda no GitHub Actions (a cada 6 horas) e também localmente: node catalog/scripts/refresh.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = path.join(here, '..', 'catalog.json');
const REPO = process.env.GITHUB_REPOSITORY || 'LuizF13/leve';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const VT_KEY = process.env.VT_API_KEY || '';

const gh = async (url) => {
  const res = await fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'leve-catalog', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} em ${url}`);
  return res.json();
};

async function sha256Of(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'leve-catalog' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const hash = createHash('sha256');
  for await (const chunk of res.body) hash.update(chunk);
  return hash.digest('hex');
}

async function virusTotal(sha256) {
  const link = `https://www.virustotal.com/gui/file/${sha256}`;
  if (!VT_KEY) return { link, checked: false };
  const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: { 'x-apikey': VT_KEY } });
  if (res.status === 404) return { link, checked: true, known: false };
  if (!res.ok) return { link, checked: false };
  const s = (await res.json()).data.attributes.last_analysis_stats;
  await new Promise((r) => setTimeout(r, 16000)); // plano grátis: 4 consultas por minuto
  return { link, checked: true, known: true, malicious: s.malicious, suspicious: s.suspicious, harmless: s.harmless, undetected: s.undetected, date: new Date().toISOString() };
}

async function refreshApp(app) {
  if (!app.repo) return;
  const repo = await gh(`/repos/${app.repo}`);
  if (!repo) { app.latest = null; app.unavailable = 'Repositório não encontrado'; return; }
  delete app.unavailable;
  app.repoInfo = { stars: repo.stargazers_count, license: repo.license?.spdx_id || null, owner: repo.owner.login, ownerType: repo.owner.type, archived: repo.archived, pushed: repo.pushed_at };
  if (!app.icon) app.iconFallback = `https://github.com/${repo.owner.login}.png?size=128`;

  const releases = (await gh(`/repos/${app.repo}/releases?per_page=30`)) || [];
  const stable = releases.filter((r) => !r.draft && !r.prerelease);
  const pattern = new RegExp(app.assetPattern || '\\.exe$', 'i');
  let chosen = null;
  for (const rel of stable) {
    // Prefere .exe; se não houver, aceita o que o padrão permitir (msixbundle etc.).
    const assets = rel.assets.filter((a) => pattern.test(a.name));
    const asset = assets.find((a) => /\.exe$/i.test(a.name)) || assets[0];
    if (asset) { chosen = { rel, asset }; break; }
  }
  app.stats = app.stats || {};
  app.stats.downloads = releases.reduce((n, r) => n + r.assets.reduce((m, a) => m + (pattern.test(a.name) ? a.download_count : 0), 0), 0);

  if (!chosen) { app.latest = null; return; }
  const { rel, asset } = chosen;
  const same = app.latest && app.latest.url === asset.browser_download_url && app.latest.sha256;
  const sha256 = same ? app.latest.sha256 : (asset.digest?.startsWith('sha256:') ? asset.digest.slice(7) : await sha256Of(asset.browser_download_url));
  app.latest = {
    version: (rel.tag_name || '').replace(/^v/i, ''),
    published: rel.published_at,
    assetName: asset.name,
    url: asset.browser_download_url,
    size: asset.size,
    sha256
  };
  if (!same || !app.virustotal || (VT_KEY && !app.virustotal.checked)) app.virustotal = await virusTotal(sha256);
}

async function refreshLikes(app) {
  if (!app.issue) return;
  const issue = await gh(`/repos/${REPO}/issues/${app.issue}`);
  if (issue) { app.stats = app.stats || {}; app.stats.likes = issue.reactions?.['+1'] || 0; app.issueUrl = issue.html_url; }
}

const catalog = JSON.parse(await readFile(CATALOG, 'utf8'));
for (const app of catalog.apps) {
  try {
    await refreshApp(app);
    await refreshLikes(app);
    console.log(`✔ ${app.name}: ${app.latest ? `v${app.latest.version} (${app.latest.assetName})` : 'sem instalador'}`);
  } catch (e) {
    console.log(`✖ ${app.name}: ${e.message}`);
  }
}
catalog.updated = new Date().toISOString();
await writeFile(CATALOG, JSON.stringify(catalog, null, 2) + '\n');
