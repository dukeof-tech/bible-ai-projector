const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set([
  'get-state', 'get-chapter', 'get-books', 'search', 'show', 'step', 'blank', 'clear',
  'set-settings', 'projector-fullscreen', 'transcript', 'selftest-done',
  'list-backgrounds', 'add-background', 'remove-background',
  'check-update', 'install-update',
]);
const EVENTS = new Set(['state', 'detection', 'update']);

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, payload) => {
    if (!INVOKE.has(channel)) throw new Error(`Unknown channel ${channel}`);
    return ipcRenderer.invoke(channel, payload);
  },
  on: (channel, fn) => {
    if (!EVENTS.has(channel)) throw new Error(`Unknown event ${channel}`);
    const handler = (_e, data) => fn(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
