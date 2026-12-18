// Roda antes da página aparecer: aplica o tema e a cor do carregamento salvos, sem piscar.
(function () {
  const theme = localStorage.getItem('leve.theme') || 'light';
  const dark = theme === 'dark' || theme === 'neon' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (theme === 'neon') document.documentElement.dataset.skin = 'neon';

  // Cor do loader: "leve" (azul e violeta), "random" (uma cor nova a cada abertura) ou "theme" (cinza do tema).
  const mode = localStorage.getItem('leve.loaderColor') || 'leve';
  const root = document.documentElement.style;
  const set = (one, two) => {
    root.setProperty('--loader-one', one);
    root.setProperty('--loader-two', two);
    root.setProperty('--loader-three', one + '80');
    root.setProperty('--loader-four', two + '80');
    root.setProperty('--loader-five', one + '40');
  };
  const hsl2hex = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  };
  // Datas especiais: Natal (1 a 26/12) e Ano Novo (27/12 a 2/1), a não ser que estejam desligadas.
  const now = new Date();
  const m = now.getMonth() + 1, day = now.getDate();
  const season = localStorage.getItem('leve.season') === 'off' ? ''
    : m === 12 && day <= 26 ? 'christmas'
    : (m === 12 && day >= 27) || (m === 1 && day <= 2) ? 'newyear' : '';
  if (season) document.documentElement.dataset.season = season;

  if (theme === 'neon' && mode === 'leve') {
    set('#ff3d8b', '#7c3aed');
  } else if (season && mode === 'leve') {
    if (season === 'christmas') set('#f87171', '#15803d'); else set('#fde047', '#a16207');
  } else if (mode === 'random') {
    const h = Math.floor(Math.random() * 360);
    set(hsl2hex(h, 100, 64), hsl2hex((h + 325) % 360, 72, 42));
  } else if (mode === 'theme') {
    if (dark) set('#fafafa', '#525252'); else set('#525252', '#0a0a0a');
    window.__leveLoaderMono = true;
  }
})();
