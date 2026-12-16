const { contextBridge, ipcRenderer } = require('electron');

// A failed call becomes a normal { ok: false, error } answer instead of an unhandled error that leaves the page waiting.
const call = (channel) => async (...args) => {
  try { return await ipcRenderer.invoke(channel, ...args); } catch (err) { return { ok: false, error: `Internal error (${channel}): ${String((err && err.message) || err).slice(0, 200)}` }; }
};

// Update pill (renderer/updater-ui.js): state comes from the main process, actions are plain calls.
contextBridge.exposeInMainWorld('frostUpdate', {
  get: call('update:get'),
  check: call('update:check'),
  download: call('update:download'),
  install: call('update:install'),
  onState: (fn) => { if (typeof fn === 'function') ipcRenderer.on('update:state', (_e, s) => fn(s)); },
});

contextBridge.exposeInMainWorld('frost', {
  log: (text) => ipcRenderer.send('app:log', String(text)),
  appInfo: call('app:info'),
  windowControl: (action) => ipcRenderer.send('win:control', action),
  openLink: call('app:openLink'),
  getVersions: call('versions:get'),
  performance: {
    mods: call('perf:mods'),
    plan: call('perf:plan'),
    preview: call('perf:preview'),
    apply: call('perf:apply'),
    undo: call('perf:undo'),
    fps: call('perf:fps'),
  },
  servers: {
    list: call('servers:list'),
    add: call('servers:add'),
    update: call('servers:update'),
    remove: call('servers:remove'),
    ping: call('servers:ping'),
  },
  crash: {
    list: call('crash:list'),
    analyze: call('crash:analyze'),
    export: call('crash:export'),
    openLogs: call('crash:openLogs'),
  },
  playtime: { get: call('playtime:get') },
  instfiles: {
    content: call('instfiles:content'),
    toggle: call('instfiles:toggle'),
    remove: call('instfiles:remove'),
    worlds: call('instfiles:worlds'),
    screenshots: call('instfiles:screenshots'),
    files: call('instfiles:files'),
    openFolder: call('instfiles:openFolder'),
  },
  instances: {
    list: call('instances:list'),
    size: call('instances:size'),
    open: call('instances:open'),
    backup: call('instances:backup'),
    backups: call('instances:backups'),
    restore: call('instances:restore'),
    deleteBackup: call('instances:deleteBackup'),
    delete: call('instances:delete'),
    onProgress: (cb) => {
      const f = (_e, d) => cb(d);
      ipcRenderer.on('backup:progress', f);
      return () => ipcRenderer.removeListener('backup:progress', f);
    },
  },
  content: {
    config: call('content:config'),
    setKey: call('content:setKey'),
    exportPack: call('content:exportPack'),
    gameVersions: call('content:gameVersions'),
    categories: call('content:categories'),
    search: call('content:search'),
    details: call('content:details'),
    worlds: call('content:worlds'),
    installed: call('content:installed'),
    detect: call('content:detect'),
    updates: call('content:updates'),
    install: call('content:install'),
    update: call('content:update'),
    remove: call('content:remove'),
    cancel: call('install:cancel'),
    onProgress: (cb) => {
      const f = (_e, p) => cb(p);
      ipcRenderer.on('content:progress', f);
      return () => ipcRenderer.removeListener('content:progress', f);
    },
  },
  modrinth: {
    search: call('mr:search'),
    categories: call('mr:categories'),
    project: call('mr:project'),
    gameVersions: call('mr:gameVersions'),
    plan: call('mr:plan'),
    install: call('mr:install'),
    installed: call('mr:installed'),
    modpackInstalled: call('mr:modpackInstalled'),
    installModpack: call('mr:modpackInstall'),
    removeModpack: call('mr:modpackRemove'),
    toggle: call('mr:toggle'),
    remove: call('mr:remove'),
    onProgress: (cb) => {
      const f = (_e, d) => cb(d);
      ipcRenderer.on('mr:progress', f);
      return () => ipcRenderer.removeListener('mr:progress', f);
    },
  },
  loader: {
    info: call('loader:info'),
  },
  game: {
    launch: call('game:launch'),
    stop: call('game:stop'),
    state: call('game:state'),
    onStatus: (cb) => {
      const f = (_e, d) => cb(d);
      ipcRenderer.on('game:status', f);
      return () => ipcRenderer.removeListener('game:status', f);
    },
  },
  install: {
    start: call('install:start'),
    cancel: call('install:cancel'),
    status: call('install:status'),
    onProgress: (cb) => {
      const f = (_e, d) => cb(d);
      ipcRenderer.on('install:progress', f);
      return () => ipcRenderer.removeListener('install:progress', f);
    },
  },
  java: {
    detect: call('java:detect'),
    required: call('java:required'),
  },
  sys: { info: call('sys:info'), driverPage: call('sys:driverPage'), undo: call('sys:undo') },
  settings: {
    get: call('settings:get'),
    set: call('settings:set'),
  },
  profiles: {
    list: call('profiles:list'),
    create: call('profiles:create'),
    rename: call('profiles:rename'),
    select: call('profiles:select'),
    setModel: call('profiles:setModel'),
    remove: call('profiles:remove'),
  },
  capes: {
    import: call('capes:import'),
    remove: call('capes:remove'),
    setSpeed: call('capes:setSpeed'),
    data: call('capes:data'),
  },
  skins: {
    import: call('skins:import'),
    remove: call('skins:remove'),
    data: call('skins:data'),
  },
});
