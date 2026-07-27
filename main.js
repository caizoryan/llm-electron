import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import functions from './functions.js';
import {
  initialize as initializeAgentBridge,
  getAvailableModels,
  createNewSession,
  openSession,
  continueRecentSession,
  listSessions,
  sendPrompt,
  setModel,
  setThinkingLevel,
  abortSession,
} from './dist/main/agentBridge.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow;

app.whenReady().then(async () => {
  mainWindow = new BrowserWindow({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  });

  await initializeAgentBridge(mainWindow);

  mainWindow.loadFile('./dist/frontend/index.html');
});

// Existing filesystem IPC handlers (still used by the frontend)
Object.entries(functions).forEach(([name, fn]) => ipcMain.handle(name, fn));

// Agent bridge IPC handlers
ipcMain.handle('agent:getAvailableModels', async () => getAvailableModels());
ipcMain.handle('agent:createSession', async (_event, args) => createNewSession(args));
ipcMain.handle('agent:openSession', async (_event, path) => openSession(path));
ipcMain.handle('agent:continueRecentSession', async (_event, cwd) => continueRecentSession(cwd));
ipcMain.handle('agent:listSessions', async (_event, cwd) => listSessions(cwd));
ipcMain.handle('agent:prompt', async (_event, text) => sendPrompt(text));
ipcMain.handle('agent:setModel', async (_event, { provider, id }) => setModel(provider, id));
ipcMain.handle('agent:setThinkingLevel', async (_event, level) => setThinkingLevel(level));
ipcMain.handle('agent:abort', async () => abortSession());
