// Gera renderer/icons.js com os ícones Solar (icones.js.org) usados no app
// e build/icon.png (ícone do aplicativo e do instalador).
// Rode com: npm run icons
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const solar = require('@iconify-json/solar/icons.json');

const WANT = {
  overview: 'home-smile-bold-duotone',
  apps: 'widget-5-bold-duotone',
  startup: 'rocket-2-bold-duotone',
  uninstall: 'trash-bin-trash-bold-duotone',
  about: 'info-circle-bold-duotone',
  search: 'magnifer-linear',
  refresh: 'refresh-linear',
  close: 'close-circle-bold',
  cpu: 'cpu-bolt-bold-duotone',
  ram: 'server-square-bold-duotone',
  clock: 'clock-circle-bold-duotone',
  shield: 'shield-check-bold-duotone',
  lock: 'lock-keyhole-minimalistic-bold',
  download: 'download-minimalistic-bold',
  check: 'check-circle-bold',
  danger: 'danger-triangle-bold',
  window: 'window-frame-bold-duotone',
  leaf: 'feather-bold',
  bolt: 'bolt-bold-duotone',
  box: 'box-bold-duotone'
};

function svg(name) {
  const icon = solar.icons[name] || (solar.aliases && solar.aliases[name] && solar.icons[solar.aliases[name].parent]);
  if (!icon) throw new Error('Ícone não encontrado na coleção Solar: ' + name);
  const w = icon.width || solar.width || 24;
  const h = icon.height || solar.height || 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="1em" height="1em">${icon.body}</svg>`;
}

const out = {};
for (const [key, name] of Object.entries(WANT)) out[key] = svg(name);
fs.writeFileSync(
  path.join(__dirname, '..', 'renderer', 'icons.js'),
  '// Gerado por scripts/build-icons.js. Ícones: Solar (480 Design), licença CC BY 4.0, via icones.js.org\n' +
    'window.ICONS = ' + JSON.stringify(out, null, 2) + ';\n'
);

// Ícone do app: quadrado arredondado estilo Apple com degradê e a folha branca.
const leaf = solar.icons[WANT.leaf].body.replace(/currentColor/g, '#ffffff');
const appSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5EE7B0"/><stop offset="0.55" stop-color="#22B8CF"/><stop offset="1" stop-color="#3B6CF6"/>
    </linearGradient>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#g)"/>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#s)"/>
  <g transform="translate(232 232) scale(23.33)">${leaf}</g>
</svg>`;

sharp(Buffer.from(appSvg)).resize(512, 512).png().toFile(path.join(__dirname, '..', 'build', 'icon.png'))
  .then(() => fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.png'), path.join(__dirname, '..', 'renderer', 'logo.png')))
  .then(() => console.log('Ícones gerados.'))
  .catch((e) => { console.error(e); process.exit(1); });
