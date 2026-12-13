// Personalizar: cursor do mouse (estilos que vêm no Windows) e papéis de parede oficiais da família
// Leve, desenhados aqui mesmo na resolução da tela (nada é baixado). Aplicar troca o anterior; antes
// da primeira troca o Leve guarda o que você tinha, para dar para voltar.
(function () {
  const P = { state: null, busy: false };
  const qs = (s, r = document) => r.querySelector(s);

  // Nomes em português para os estilos de cursor do Windows.
  const CURSOR_NAMES = {
    'Windows Aero': 'Padrão do Windows', 'Windows Aero L': 'Padrão grande', 'Windows Aero XL)': 'Padrão extra grande', 'Windows Aero XL': 'Padrão extra grande',
    'Windows Black': 'Preto', 'Windows Black (large)': 'Preto grande', 'Windows Black (extra large)': 'Preto extra grande',
    'Windows Inverted': 'Invertido', 'Windows Inverted (large)': 'Invertido grande', 'Windows Inverted (extra large)': 'Invertido extra grande',
    'Windows Standard (large)': 'Clássico grande', 'Windows Standard (extra large)': 'Clássico extra grande', Magnified: 'Ampliado'
  };
  const cursorName = (k) => CURSOR_NAMES[k] || k;

  // Papéis de parede oficiais: manchas de luz desfocadas sobre um fundo, com um grão bem leve.
  const WALLS = [
    { id: 'leve', name: 'Leve', base: '#0b0b16', blobs: [['#8ab4ff', 0.22, 0.28, 0.55], ['#4b3df5', 0.75, 0.62, 0.62], ['#c4b5fd', 0.55, 0.12, 0.32]] },
    { id: 'ilha', name: 'Ilha', base: '#020b0d', blobs: [['#5eead4', 0.25, 0.72, 0.52], ['#0e7490', 0.72, 0.35, 0.62], ['#22d3ee', 0.52, 0.95, 0.38]], pill: true },
    { id: 'aurora', name: 'Aurora', base: '#05060f', blobs: [['#22d3ee', 0.18, 0.32, 0.5], ['#a855f7', 0.6, 0.42, 0.56], ['#ec4899', 0.86, 0.78, 0.44]] },
    { id: 'por-do-sol', name: 'Pôr do sol', base: '#140708', blobs: [['#f97316', 0.25, 0.78, 0.55], ['#f43f5e', 0.7, 0.35, 0.52], ['#facc15', 0.5, 0.98, 0.34]] },
    { id: 'menta', name: 'Menta', base: '#03120c', blobs: [['#22c55e', 0.3, 0.35, 0.55], ['#a3e635', 0.76, 0.76, 0.42], ['#14b8a6', 0.6, 0.12, 0.4]] },
    { id: 'grafite', name: 'Grafite', base: '#0c0c0e', blobs: [['#52525b', 0.3, 0.3, 0.6], ['#a1a1aa', 0.78, 0.72, 0.4], ['#27272a', 0.5, 0.55, 0.8]] },
    { id: 'nuvem', name: 'Nuvem (claro)', base: '#f5f5f7', blobs: [['#c7d2fe', 0.25, 0.3, 0.6], ['#bae6fd', 0.76, 0.66, 0.55], ['#fbcfe8', 0.55, 0.9, 0.42]] }
  ];
  function drawWall(c, w, h, wall) {
    const ctx = c.getContext('2d');
    ctx.fillStyle = wall.base;
    ctx.fillRect(0, 0, w, h);
    ctx.filter = `blur(${Math.round(w * 0.06)}px)`;
    for (const [color, x, y, r] of wall.blobs) {
      const g = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w);
      g.addColorStop(0, color + 'e6');
      g.addColorStop(1, color + '00');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.filter = 'none';
    // Grão leve, para o degradê não ficar "em faixas".
    const n = document.createElement('canvas');
    n.width = n.height = 128;
    const nx = n.getContext('2d');
    const img = nx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 10; }
    nx.putImageData(img, 0, 0);
    ctx.fillStyle = ctx.createPattern(n, 'repeat');
    ctx.fillRect(0, 0, w, h);
    if (wall.pill) { // a ilha, pequenininha, no topo
      const pw = w * 0.11, ph = pw * 0.24, px = (w - pw) / 2, py = h * 0.012;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, ph / 2);
      ctx.fill();
    }
  }

  function render() {
    const st = P.state;
    if (!st) return;
    // Cursores
    const curArrow = (st.cursor.arrow || '').toLowerCase();
    const list = st.cursor.schemes.filter((s, i, a) => a.findIndex((x) => x.arrow.toLowerCase() === s.arrow.toLowerCase()) === i);
    qs('#cursorGrid').innerHTML = list.map((s) => {
      const on = s.arrow.toLowerCase() === curArrow;
      const css = s.preview ? `style="cursor: url('${s.preview}'), auto"` : '';
      return `<button class="perso-tile cursor-tile${on ? ' on' : ''}" data-cursor="${s.key.replace(/"/g, '&quot;')}" ${css} title="Passe o mouse aqui para ver o cursor">
        <span class="cursor-prev">${s.preview ? `<img src="${s.preview}" alt="">` : window.ICONS.cursor}</span>
        <b>${cursorName(s.key)}</b><span class="perso-state">${on ? 'Em uso' : 'Aplicar'}</span></button>`;
    }).join('');
    qs('#cursorRestore').classList.toggle('hidden', !st.hasCursorBackup);
    // Papéis de parede
    qs('#wallGrid').innerHTML = WALLS.map((w) => `<button class="perso-tile wall-tile${st.appliedWallpaper === w.id ? ' on' : ''}" data-wall="${w.id}">
      <canvas width="320" height="180"></canvas><b>${w.name}</b><span class="perso-state">${st.appliedWallpaper === w.id ? 'Em uso' : 'Aplicar'}</span></button>`).join('') +
      `<button class="perso-tile wall-tile pick${st.appliedWallpaper === 'arquivo' ? ' on' : ''}" id="wallPick"><span class="pick-ic">${window.ICONS.wallpaper}</span><b>Imagem do PC</b><span class="perso-state">${st.appliedWallpaper === 'arquivo' ? 'Em uso' : 'Escolher'}</span></button>`;
    qs('#wallGrid').querySelectorAll('[data-wall]').forEach((b) => drawWall(qs('canvas', b), 320, 180, WALLS.find((w) => w.id === b.dataset.wall)));
    qs('#wallRestore').classList.toggle('hidden', !st.hasWallpaperBackup);
  }

  async function load() {
    const r = await leve.perso.state();
    if (r.ok) { P.state = r.data; render(); } else toast(r.error, 'err');
  }
  async function run(fn, okText) {
    if (P.busy) return;
    P.busy = true;
    document.body.classList.add('perso-busy');
    const r = await fn();
    P.busy = false;
    document.body.classList.remove('perso-busy');
    if (r && r.ok === false) toast(r.error, 'err'); else if (r && r.data !== false) toast(okText);
    load();
  }

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cursor]');
    if (c) return run(() => leve.perso.applyCursor(c.dataset.cursor), `Cursor "${cursorName(c.dataset.cursor)}" aplicado`);
    const w = e.target.closest('[data-wall]');
    if (w) {
      const wall = WALLS.find((x) => x.id === w.dataset.wall);
      return run(async () => {
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.round(screen.width * dpr), ch = Math.round(screen.height * dpr);
        const cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        drawWall(cv, cw, ch, wall);
        return leve.perso.applyWallpaper(wall.id, cv.toDataURL('image/png'));
      }, `Papel de parede "${wall.name}" aplicado`);
    }
    if (e.target.closest('#wallPick')) return run(() => leve.perso.pickWallpaper(), 'Papel de parede aplicado');
    if (e.target.closest('#cursorRestore')) return run(() => leve.perso.restoreCursor(), 'Cursor de antes de volta');
    if (e.target.closest('#wallRestore')) return run(() => leve.perso.restoreWallpaper(), 'Papel de parede de antes de volta');
  });

  pageHooks.personalize = load;
})();
