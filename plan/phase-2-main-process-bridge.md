# Phase 2: Main Process SDK Bridge

## Goal

Create the bridge between the pi-sdk (which runs in Node.js) and the Electron renderer process. This bridge will own the active `AgentSession`, expose IPC methods for the frontend, and forward pi-sdk events to the renderer.

At the end of this phase the Electron main process will be able to create a pi-sdk session, send it a prompt, stream events back to the renderer, and handle model/thinking changes — even though the frontend still consumes the old event shapes.

## Context

The frontend is currently a browser-like renderer process. It cannot import Node-only packages like pi-sdk directly. The existing `main.js` only registers filesystem IPC handlers (`readFile`, `writeFile`, etc.) in `functions.js`.

We are moving all LLM/agent logic out of the renderer and into the main process. The frontend will communicate with the main process through a new set of IPC channels.

Pi-sdk entry points we will use:

```typescript
import {
  createAgentSession,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  DefaultResourceLoader,
} from "@earendil-works/pi-coding-agent";
```

Key concepts:

- `ModelRuntime` is created once. It reads `~/.pi/agent/auth.json` and `~/.pi/agent/models.json` and provides available models.
- `SessionManager.create(cwd)` creates a new persistent session file in `~/.pi/agent/sessions/`.
- `SessionManager.open(path)` opens an existing session file.
- `SessionManager.continueRecent(cwd)` resumes the most recent session for a project.
- `SessionManager.list(cwd)` lists sessions for a project.
- `createAgentSession({ sessionManager, modelRuntime, ... })` returns `{ session, extensionsResult, modelFallbackMessage? }`.
- `AgentSession` has methods: `prompt(text)`, `steer(text)`, `followUp(text)`, `setModel(model)`, `setThinkingLevel(level)`, `abort()`, `subscribe(listener)`.
- `session.subscribe(listener)` returns an unsubscribe function. The listener receives `AgentSessionEvent` objects.

## What you need to know

### IPC patterns in Electron

- `ipcMain.handle(channel, async (event, ...args) => result)` — for request/response calls from renderer.
- `ipcMain.on(channel, (event, ...args) => { ... })` — for fire-and-forget messages.
- `event.sender.send(channel, ...args)` — send a message from main to a specific renderer.
- `BrowserWindow.getFocusedWindow().webContents.send(channel, ...args)` — send to the focused window.
- Since this app has one main window, we can store a reference to `mainWindow` and use `mainWindow.webContents.send("agent:event", event)`.

### Pi-sdk event forwarding

Pi-sdk events are plain objects. They are serializable, but some may contain functions or large nested structures. We will forward the entire event object to the renderer and let the frontend map it to UI events.

### Session lifecycle

We will keep one active `AgentSession` reference in the main process. When the user creates a new session, opens another, or continues recent, we dispose the old session and create a new one.

```typescript
let activeSession: AgentSession | null = null;

async function disposeActiveSession() {
  if (activeSession) {
    activeSession.dispose();
    activeSession = null;
  }
}
```

### Tools

We enable `read`, `write`, `edit`, `grep`, `find`, `ls` and exclude `bash`:

```typescript
const { session } = await createAgentSession({
  sessionManager,
  modelRuntime,
  tools: ["read", "write", "edit", "grep", "find", "ls"],
});
```

### Model selection

The frontend will eventually ask for available models. In the main process:

```typescript
const available = await modelRuntime.getAvailable();
```

Returns models that have valid auth configured.

To set a model on an existing session:

```typescript
await session.setModel(model);
```

### Thinking levels

Pi-sdk thinking levels are strings: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`.

```typescript
session.setThinkingLevel("medium");
```

## Changes

### 1. Create `src/main/agentBridge.ts`

This file is the core of the rewrite. It must be a TypeScript module that runs in the Electron main process.

Responsibilities:

- Initialize `ModelRuntime`.
- Provide session lifecycle functions.
- Forward events to the renderer.
- Expose IPC-friendly functions.

Skeleton:

```typescript
import {
  createAgentSession,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  DefaultResourceLoader,
  type AgentSession,
  type Model,
  type ThinkingLevel,
} from "@earendil-works/pi-coding-agent";

let modelRuntime: Awaited<ReturnType<typeof ModelRuntime.create>> | null = null;
let activeSession: AgentSession | null = null;
let sendEvent: (event: any) => void = () => {};

export async function initialize(mainWindow: Electron.BrowserWindow) {
  sendEvent = (event) => mainWindow.webContents.send("agent:event", event);
  modelRuntime = await ModelRuntime.create();
}

export async function getAvailableModels() {
  if (!modelRuntime) throw new Error("ModelRuntime not initialized");
  return modelRuntime.getAvailable();
}

export async function createNewSession({ cwd, name }: { cwd: string; name?: string }) {
  await disposeActiveSession();
  const sessionManager = SessionManager.create(cwd);
  const { session } = await createAgentSession({
    sessionManager,
    modelRuntime: modelRuntime!,
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    settingsManager: SettingsManager.create(),
  });
  activeSession = session;
  subscribeToSession(session);
  return { path: session.sessionFile, id: session.sessionId };
}

export async function openSession(path: string) {
  await disposeActiveSession();
  const sessionManager = SessionManager.open(path);
  const { session } = await createAgentSession({
    sessionManager,
    modelRuntime: modelRuntime!,
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    settingsManager: SettingsManager.create(),
  });
  activeSession = session;
  subscribeToSession(session);
  return { path: session.sessionFile, id: session.sessionId };
}

export async function continueRecentSession(cwd: string) {
  await disposeActiveSession();
  const sessionManager = SessionManager.continueRecent(cwd);
  const { session, modelFallbackMessage } = await createAgentSession({
    sessionManager,
    modelRuntime: modelRuntime!,
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    settingsManager: SettingsManager.create(),
  });
  activeSession = session;
  subscribeToSession(session);
  return { path: session.sessionFile, id: session.sessionId, modelFallbackMessage };
}

export async function listSessions(cwd: string) {
  return SessionManager.list(cwd);
}

export async function sendPrompt(text: string) {
  if (!activeSession) throw new Error("No active session");
  await activeSession.prompt(text);
}

export async function setModel(provider: string, id: string) {
  if (!activeSession) throw new Error("No active session");
  if (!modelRuntime) throw new Error("ModelRuntime not initialized");
  const model = modelRuntime.getModel(provider, id);
  if (!model) throw new Error(`Model not found: ${provider}/${id}`);
  await activeSession.setModel(model);
}

export async function setThinkingLevel(level: ThinkingLevel) {
  if (!activeSession) throw new Error("No active session");
  activeSession.setThinkingLevel(level);
}

export async function abortSession() {
  if (!activeSession) throw new Error("No active session");
  await activeSession.abort();
}

function subscribeToSession(session: AgentSession) {
  session.subscribe((event) => {
    sendEvent(event);
  });
}

async function disposeActiveSession() {
  if (activeSession) {
    activeSession.dispose();
    activeSession = null;
  }
}
```

Note: The exact `SessionManager.create` signature may take an optional name or options. Verify against the installed pi-sdk version.

### 2. Update `main.js`

Import and initialize the bridge when the main window is created.

```javascript
import { initialize as initializeAgentBridge } from './src/main/agentBridge.js';

app.whenReady().then(() => {
  mainWindow = new BrowserWindow({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  initializeAgentBridge(mainWindow);

  mainWindow.loadFile('./dist/frontend/index.html');
});
```

Remove the old `Object.entries(functions).forEach(...)` if those functions are no longer needed, or keep only the fs functions. Since the plan keeps the fs IPC for frontend use, keep `functions.js` registration.

### 3. Register IPC handlers in `main.js`

Add `ipcMain.handle` calls for the new channels. You can put them directly in `main.js` or in a helper imported from `src/main/agentBridge.ts`.

```javascript
import {
  getAvailableModels,
  createNewSession,
  openSession,
  continueRecentSession,
  listSessions,
  sendPrompt,
  setModel,
  setThinkingLevel,
  abortSession,
} from './src/main/agentBridge.js';

ipcMain.handle('agent:getAvailableModels', async () => getAvailableModels());
ipcMain.handle('agent:createSession', async (_event, args) => createNewSession(args));
ipcMain.handle('agent:openSession', async (_event, path) => openSession(path));
ipcMain.handle('agent:continueRecentSession', async (_event, cwd) => continueRecentSession(cwd));
ipcMain.handle('agent:listSessions', async (_event, cwd) => listSessions(cwd));
ipcMain.handle('agent:prompt', async (_event, text) => sendPrompt(text));
ipcMain.handle('agent:setModel', async (_event, { provider, id }) => setModel(provider, id));
ipcMain.handle('agent:setThinkingLevel', async (_event, level) => setThinkingLevel(level));
ipcMain.handle('agent:abort', async () => abortSession());
```

### 4. Update `preload.js`

Expose the new IPC methods to the renderer:

```javascript
contextBridge.exposeInMainWorld('electronAPI', {
  // existing fs methods
  readFile: (args) => ipcRenderer.invoke('readFile', args),
  writeFile: (args) => ipcRenderer.invoke('writeFile', args),
  readFirstNLines: (args) => ipcRenderer.invoke('readFirstNLines', args),
  listFiles: (args) => ipcRenderer.invoke('listFiles', args),

  // new agent bridge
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
```

### 5. Remove old agent imports from `main.js`

If `main.js` imports anything from `src/agent/`, remove those imports. The only agent-related import should be `src/main/agentBridge.js`.

### 6. Add type declarations for `window.electronAPI`

If the project uses TypeScript in the frontend, create or update a global type declaration so `window.electronAPI` is typed.

Create `src/frontend/types.d.ts`:

```typescript
export {};

declare global {
  interface Window {
    electronAPI: {
      readFile: (args: [string]) => Promise<{ success: boolean; content?: string; error?: string }>;
      writeFile: (args: [string, string]) => Promise<{ success: boolean; error?: string }>;
      readFirstNLines: (args: [string, number]) => Promise<{ success: boolean; lines?: string[]; error?: string }>;
      listFiles: (args: [string]) => Promise<{ success: boolean; files?: string; error?: string }>;

      getAvailableModels: () => Promise<any[]>;
      createSession: (args: { cwd: string; name?: string }) => Promise<{ path?: string; id: string; modelFallbackMessage?: string }>;
      openSession: (path: string) => Promise<{ path?: string; id: string }>;
      continueRecentSession: (cwd: string) => Promise<{ path?: string; id: string; modelFallbackMessage?: string }>;
      listSessions: (cwd: string) => Promise<any[]>;
      prompt: (text: string) => Promise<void>;
      setModel: (args: { provider: string; id: string }) => Promise<void>;
      setThinkingLevel: (level: string) => Promise<void>;
      abort: () => Promise<void>;
      onAgentEvent: (callback: (event: any) => void) => void;
    };
  }
}
```

### 7. Verify the bridge compiles

Run:

```bash
npm run build
```

This will likely still fail in the frontend because `sessionRenderer.ts` imports the deleted `../agent/agent.js`, but the main-process code should compile. If it does not, fix TypeScript errors in `src/main/agentBridge.ts` before moving to Phase 3.

## Acceptance Criteria

- `src/main/agentBridge.ts` exists and compiles.
- `main.js` initializes the bridge and registers all IPC handlers.
- `preload.js` exposes all new `agent:*` methods.
- The frontend can call `window.electronAPI.getAvailableModels()` without runtime errors (event handling comes in Phase 3).
- `npm run build` fails only in frontend files that still reference deleted `src/agent/agent.ts`.

## Next Phase

Phase 3: Frontend Event Migration — rewrite `src/frontend/sessionRenderer.ts` and related files to consume pi-sdk events via IPC.
