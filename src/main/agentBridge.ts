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
// History mapping
// ---------------------------------------------------------------------------
function mapAgentMessageToHistory(message: any): any | null {
  if (!message) return null;

  if (message.role === "user") {
    const content =
      typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : (message.content || [])
            .filter((c: any) => c.type === "text")
            .map((c: any) => ({ type: "text", text: c.text }));
    return {
      type: "message",
      role: "user",
      content,
      timestamp: message.timestamp,
    };
  }

  if (message.role === "assistant") {
    const content = (message.content || []).map((c: any) => {
      if (c.type === "toolCall") {
        return {
          type: "toolCall",
          id: c.id,
          name: c.name,
          arguments:
            typeof c.arguments === "string"
              ? c.arguments
              : JSON.stringify(c.arguments ?? {}),
        };
      }
      return c;
    });

    return {
      type: "message",
      role: "assistant",
      content,
      model: message.model,
      usage: message.usage
        ? {
            input: message.usage.input,
            output: message.usage.output,
            cacheRead: message.usage.cacheRead,
            cacheWrite: message.usage.cacheWrite,
            totalTokens: message.usage.totalTokens,
          }
        : undefined,
      stopReason: message.stopReason,
      errorMessage: message.errorMessage,
      timestamp: message.timestamp,
    };
  }

  if (message.role === "toolResult") {
    const content = (message.content || [])
      .filter((c: any) => c.type === "text")
      .map((c: any) => ({ type: "text", text: c.text }));
    return {
      type: "message",
      role: "tool",
      toolCallId: message.toolCallId,
      toolName: message.toolName,
      content,
      isError: message.isError,
      timestamp: message.timestamp,
    };
  }

  // Skip extended messages (bashExecution, custom, branch/compaction summaries)
  return null;
}

function buildSessionHistory(sessionManager: any) {
  const context = sessionManager.buildSessionContext();
  return (context.messages || [])
    .map(mapAgentMessageToHistory)
    .filter(Boolean);
}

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
  const history = buildSessionHistory(sessionManager);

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
    history,
    modelFallbackMessage,
  };
}

export async function continueRecentSession(cwd: string) {
  await disposeActiveSession();

  const sessionManager = SessionManager.continueRecent(cwd);
  const history = buildSessionHistory(sessionManager);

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
    history,
    modelFallbackMessage,
  };
}

export async function listSessions() {
  const sessions = await SessionManager.listAll();
	
  console.log("Sessions:", JSON.stringify(sessions, null, 2));
  return sessions;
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
