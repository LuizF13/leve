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
