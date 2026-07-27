const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Existing filesystem methods
  readFile: (args) => ipcRenderer.invoke('readFile', args),
  writeFile: (args) => ipcRenderer.invoke('writeFile', args),
  appendFile: (args) => ipcRenderer.invoke('appendFile', args),
  readFirstNLines: (args) => ipcRenderer.invoke('readFirstNLines', args),
  listFiles: (args) => ipcRenderer.invoke('listFiles', args),

  // Agent bridge methods
  getAvailableModels: () => ipcRenderer.invoke('agent:getAvailableModels'),
  createSession: (args) => ipcRenderer.invoke('agent:createSession', args),
  openSession: (path) => ipcRenderer.invoke('agent:openSession', path),
  continueRecentSession: (cwd) => ipcRenderer.invoke('agent:continueRecentSession', cwd),
  listSessions: (cwd) => ipcRenderer.invoke('agent:listSessions', cwd),
  prompt: (text) => ipcRenderer.invoke('agent:prompt', text),
  setModel: (args) => ipcRenderer.invoke('agent:setModel', args),
  setThinkingLevel: (level) => ipcRenderer.invoke('agent:setThinkingLevel', level),
  abort: () => ipcRenderer.invoke('agent:abort'),
  onAgentEvent: (callback) => ipcRenderer.on('agent:event', (_event, event) => callback(event)),
});
