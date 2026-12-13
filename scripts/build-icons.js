// Gera renderer/icons.js com os ícones Solar (icones.js.org) usados no app,
// build/icon.png (ícone do aplicativo e do instalador) e copia a fonte Geist.
// Rode com: npm run icons
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const solar = require('@iconify-json/solar/icons.json');

const root = path.join(__dirname, '..');

const WANT = {
  overview: 'home-smile-linear',
  apps: 'widget-5-linear',
  startup: 'rocket-2-linear',
  uninstall: 'trash-bin-trash-linear',
  about: 'info-circle-linear',
  search: 'magnifer-linear',
  refresh: 'refresh-linear',
  close: 'close-circle-linear',
  cpu: 'cpu-bolt-linear',
  ram: 'server-square-linear',
  clock: 'clock-circle-linear',
  shield: 'shield-check-linear',
  lock: 'lock-keyhole-minimalistic-linear',
  download: 'download-minimalistic-linear',
  check: 'check-circle-linear',
  danger: 'danger-triangle-linear',
  window: 'window-frame-linear',
  leaf: 'feather-bold',
  bolt: 'bolt-linear',
  box: 'box-linear',
  chevron: 'alt-arrow-right-linear',
  power: 'power-linear',
  plus: 'add-circle-linear',
  island: 'pill-linear',
  taskbar: 'monitor-linear',
  wallpaper: 'gallery-wide-linear',
  palette: 'pallete-2-linear',
  cursor: 'cursor-linear',
  restore: 'restart-linear',
  music: 'music-note-2-linear',
  bookmark: 'bookmark-linear',
  bookmarkFill: 'bookmark-bold',
  upload: 'upload-minimalistic-linear',
  settings: 'settings-linear',
  verified: 'verified-check-bold',
  star: 'star-linear',
  like: 'like-linear',
  code: 'code-square-linear',
  link: 'link-round-linear',
  back: 'arrow-left-linear',
  explore: 'compass-linear',
  home: 'home-2-linear',
  shop: 'shop-2-linear',
  shieldFill: 'shield-check-bold',
  users: 'users-group-rounded-linear',
  fileCheck: 'file-check-linear',
  bug: 'bug-linear',
  fire: 'fire-linear',
  sparkle: 'star-shine-linear',
  alert: 'danger-circle-linear',
  bell: 'bell-linear',
  widgets: 'widget-4-linear',
  play: 'play-bold',
  desktop: 'monitor-smartphone-linear'
};

function lookup(name) {
  if (solar.icons[name]) return solar.icons[name];
  const alias = solar.aliases && solar.aliases[name];
  if (alias) return { ...solar.icons[alias.parent], ...alias };
  throw new Error('Ícone não encontrado na coleção Solar: ' + name);
}

function svg(name) {
  const icon = lookup(name);
  const w = icon.width || solar.width || 24;
  const h = icon.height || solar.height || 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="1em" height="1em">${icon.body}</svg>`;
}

const out = {};
for (const [key, name] of Object.entries(WANT)) out[key] = svg(name);
fs.writeFileSync(
  path.join(root, 'renderer', 'icons.js'),
  '// Gerado por scripts/build-icons.js. Ícones: Solar (480 Design), licença CC BY 4.0, via icones.js.org\n' +
    'window.ICONS = ' + JSON.stringify(out, null, 2) + ';\n'
);

// Fonte Geist (licença SIL OFL), embutida no app.
const fontDir = path.join(root, 'renderer', 'fonts');
fs.mkdirSync(fontDir, { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules', 'geist', 'dist', 'fonts', 'geist-sans', 'Geist-Variable.woff2'), path.join(fontDir, 'Geist-Variable.woff2'));

// Ícone do app: quadrado arredondado preto com a pena branca.
const feather = lookup(WANT.leaf).body.replace(/currentColor/g, '#fafafa');
const appSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <rect x="64" y="64" width="896" height="896" rx="208" fill="#0a0a0a"/>
  <rect x="64.5" y="64.5" width="895" height="895" rx="207.5" fill="none" stroke="#ffffff" stroke-opacity="0.12"/>
  <g transform="translate(232 232) scale(23.33)">${feather}</g>
</svg>`;

sharp(Buffer.from(appSvg)).resize(512, 512).png().toFile(path.join(root, 'build', 'icon.png'))
  .then(() => fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(root, 'renderer', 'logo.png')))
  .then(() => console.log('Ícones e fonte gerados.'))
  .catch((e) => { console.error(e); process.exit(1); });
