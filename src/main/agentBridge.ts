import {
  createAgentSession,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  getAgentDir,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";

import type { BrowserWindow } from "electron";

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------
let modelRuntime: ModelRuntime | null = null;
let activeSession: AgentSession | null = null;
let mainWindow: BrowserWindow | null = null;

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------
export async function initialize(window: BrowserWindow) {
  mainWindow = window;
  modelRuntime = await ModelRuntime.create();
}

// ---------------------------------------------------------------------------
// Model access
// ---------------------------------------------------------------------------
export async function getAvailableModels() {
  if (!modelRuntime) throw new Error("ModelRuntime not initialized");
  return modelRuntime.getAvailable();
}

export function getModel(provider: string, id: string) {
  if (!modelRuntime) throw new Error("ModelRuntime not initialized");
  return modelRuntime.getModel(provider, id);
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------
export async function createNewSession({ cwd, name }: { cwd: string; name?: string }) {
  await disposeActiveSession();

  const sessionManager = SessionManager.create(cwd);
  const { session, modelFallbackMessage } = await createAgentSession({
    cwd,
    agentDir: getAgentDir(),
    modelRuntime: modelRuntime!,
    sessionManager,
    settingsManager: SettingsManager.create(cwd),
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    thinkingLevel: "low",
  });

  if (name) {
    session.setSessionName(name);
  }

  activeSession = session;
  subscribeToSession(session);

  return {
    path: session.sessionFile,
    id: session.sessionId,
    name: session.sessionName,
    modelFallbackMessage,
  };
}

export async function openSession(path: string) {
  await disposeActiveSession();

  const sessionManager = SessionManager.open(path);
  const { session, modelFallbackMessage } = await createAgentSession({
    cwd: sessionManager.getCwd(),
    agentDir: getAgentDir(),
    modelRuntime: modelRuntime!,
    sessionManager,
    settingsManager: SettingsManager.create(sessionManager.getCwd()),
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    thinkingLevel: "low",
  });

  activeSession = session;
  subscribeToSession(session);

  return {
    path: session.sessionFile,
    id: session.sessionId,
    name: session.sessionName,
    cwd: sessionManager.getCwd(),
    modelFallbackMessage,
  };
}

export async function continueRecentSession(cwd: string) {
  await disposeActiveSession();

  const sessionManager = SessionManager.continueRecent(cwd);
  const { session, modelFallbackMessage } = await createAgentSession({
    cwd,
    agentDir: getAgentDir(),
    modelRuntime: modelRuntime!,
    sessionManager,
    settingsManager: SettingsManager.create(cwd),
    tools: ["read", "write", "edit", "grep", "find", "ls"],
    thinkingLevel: "low",
  });

  activeSession = session;
  subscribeToSession(session);

  return {
    path: session.sessionFile,
    id: session.sessionId,
    name: session.sessionName,
    cwd: sessionManager.getCwd(),
    modelFallbackMessage,
  };
}

export async function listSessions(cwd: string) {
  return SessionManager.list(cwd);
}

// ---------------------------------------------------------------------------
// Prompting and control
// ---------------------------------------------------------------------------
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

export function setThinkingLevel(level: ThinkingLevel) {
  if (!activeSession) throw new Error("No active session");
  activeSession.setThinkingLevel(level);
}

export async function abortSession() {
  if (!activeSession) throw new Error("No active session");
  await activeSession.abort();
}

// ---------------------------------------------------------------------------
// Event forwarding
// ---------------------------------------------------------------------------
function subscribeToSession(session: AgentSession) {
  session.subscribe((event) => {
    try {
      // Structured clone should handle most events; if it fails we log and
      // continue rather than crashing the bridge.
      mainWindow?.webContents.send("agent:event", event);
    } catch (err) {
      console.error("Failed to forward agent event to renderer:", err);
      mainWindow?.webContents.send("agent:event", {
        type: "forward_error",
        originalType: (event as any)?.type,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------
async function disposeActiveSession() {
  if (activeSession) {
    activeSession.dispose();
    activeSession = null;
  }
}
