const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch, fn) => ipcRenderer.on(ch, (_e, data) => fn(data));

contextBridge.exposeInMainWorld('leve', {
  stats: () => invoke('stats'),
  apps: { list: () => invoke('apps:list'), close: (p) => invoke('apps:close', p), closeAdmin: (p) => invoke('apps:closeAdmin', p) },
  startup: {
    list: () => invoke('startup:list'),
    set: (item, en) => invoke('startup:set', item, en),
    add: () => invoke('startup:add'),
    remove: (item) => invoke('startup:remove', item)
  },
  relaunchAdmin: () => invoke('app:relaunchAdmin'),
  perso: {
    state: () => invoke('perso:state'),
    applyCursor: (key) => invoke('perso:applyCursor', key),
    restoreCursor: () => invoke('perso:restoreCursor'),
    applyWallpaper: (id, dataUrl) => invoke('perso:applyWallpaper', id, dataUrl),
    pickWallpaper: () => invoke('perso:pickWallpaper'),
    restoreWallpaper: () => invoke('perso:restoreWallpaper')
  },
  store: {
    catalog: (mode) => invoke('store:catalog', mode),
    prefs: () => invoke('store:prefs'),
    setPrefs: (p) => invoke('store:setPrefs', p),
    saved: () => invoke('store:saved'),
    toggleSaved: (id) => invoke('store:toggleSaved', id),
    installed: () => invoke('store:installed'),
    running: () => invoke('store:running'),
    uninstall: (id) => invoke('store:uninstall', id),
    install: (id) => invoke('store:install', id),
    saveWave: (id) => invoke('store:saveWave', id),
    launch: (id) => invoke('store:launch', id),
    runCommand: (id, i) => invoke('store:runCommand', id, i),
    shortcut: (id) => invoke('store:shortcut', id),
    onProgress: (fn) => on('store:progress', fn),
    onOpenApp: (fn) => on('open-app', fn)
  },
  openExternal: (url) => invoke('open:external', url),
  copyText: (t) => invoke('clip:write', t),
  support: { get: () => invoke('support:get'), mail: (to) => invoke('support:mail', to) },
  notices: { list: () => invoke('notices:list'), read: (ids) => invoke('notices:read', ids), on: (fn) => on('notices', fn) },
  onOpenPage: (fn) => on('open-page', fn),
  onToast: (fn) => on('toast', fn),
  settings: { get: () => invoke('settings:get'), autostart: (en) => invoke('settings:autostart', en) },
  programs: { list: () => invoke('programs:list'), uninstall: (id) => invoke('programs:uninstall', id) },
  icon: (file) => invoke('icon', file),
  info: () => invoke('app:info'),
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    onState: (fn) => on('window:state', fn)
  },
  onTheme: (fn) => on('theme', fn),
  update: { check: () => invoke('update:check'), install: () => ipcRenderer.send('update:install'), on: (fn) => on('update', fn) }
});
