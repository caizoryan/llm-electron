# Phase 3: Frontend Event Migration

## Goal

Rewrite the frontend so it no longer runs the agent loop or imports `src/agent/agent.ts`. Instead, it calls the IPC methods from Phase 2 and consumes pi-sdk native events, mapping them to the existing UI event handlers.

At the end of this phase, sending a prompt from the UI will create a pi-sdk session, stream the response, and display tool calls and results using the existing message renderer.

## Context

The frontend currently uses a custom event system in `src/agent/events.ts` and a custom agent loop in `src/agent/agent.ts`. The frontend UI components (`sessionRenderer.ts`, `messageRenderer.ts`, `toolCallRenderer.ts`) expect events like:

- `USER_MESSAGE`
- `RESPONSE_START`
- `REASONING_DELTA`
- `TEXT_DELTA`
- `TOOL_CALL`
- `TOOL_RESULT`
- `RESPONSE_END`
- `ERROR`

Pi-sdk emits a different event stream. We will map pi-sdk events to the existing UI events so the rest of the UI code does not need to change.

Pi-sdk events you will receive:

- `message_update` — streaming content, with `assistantMessageEvent.type`:
  - `text_delta` — new text chunk.
  - `thinking_delta` — new reasoning/thinking chunk.
  - `tool_call_delta` — streaming tool call arguments.
  - `content_block_start` / `content_block_stop` — boundaries.
- `message_start` — assistant message started.
- `message_end` — assistant message ended.
- `tool_execution_start` — tool call started.
- `tool_execution_update` — streaming tool output (for tools like `bash`).
- `tool_execution_end` — tool call finished, includes result and error flag.
- `agent_start` — agent started processing a prompt.
- `agent_end` — agent finished.
- `turn_start` — a new LLM turn started.
- `turn_end` — a turn ended (assistant message + all tool results for that turn).
- `error` — an error occurred.

## What you need to know

### Current event mapping

The existing `handleAgentEvent` in `src/frontend/sessionRenderer.ts` expects events shaped like:

```typescript
{
  type: EventTypes.REASONING_DELTA,
  part: { type: "thinking", thinking: "..." }
}
```

We will produce these events from pi-sdk events.

### Pi-sdk event mapping plan

| Pi-sdk event | Mapped UI event | Notes |
|--------------|-----------------|-------|
| `message_update` with `text_delta` | `TEXT_DELTA` | `part: { type: "text", text: delta }` |
| `message_update` with `thinking_delta` | `REASONING_DELTA` | `part: { type: "thinking", thinking: delta }` |
| `message_update` with `tool_call_delta` | none for now | Accumulate if needed; tool calls are usually complete at `message_end` |
| `tool_execution_start` | `TOOL_CALL` | Create a tool call item from `toolCallId`, `toolName`, and arguments |
| `tool_execution_end` | `TOOL_RESULT` | Create a tool result message from the result |
| `message_start` | `RESPONSE_START` | Start of assistant response |
| `message_end` | `RESPONSE_END` | End of assistant message; include usage if available |
| `agent_start` | `RESPONSE_START` | Optional fallback if `message_start` is missing |
| `agent_end` | `RESPONSE_END` | Optional fallback |
| `error` | `ERROR` | `message: error.message` |

### User message

Pi-sdk does not emit an event when the user sends a prompt. The user message is added by the frontend itself before calling `window.electronAPI.prompt(text)`. So the frontend should emit `USER_MESSAGE` locally, as it does now.

### State changes

- `isAgentRunning` should be set to `true` on `agent_start` or `message_start`.
- `isAgentRunning` should be set to `false` on `agent_end` or `message_end`.
- If the pi-sdk event is `agent_end` or `message_end` and `currentMessageElement` exists, finalize it.

### Streaming assistant message

The existing `startAssistantMessage` and `endAssistantMessage` helpers still work. We accumulate `currentMessageContent` and `currentMessageReasoning` from the deltas.

### Tool calls

The existing `createToolCallItem` and `createToolCallResult` expect tool call and result shapes. The pi-sdk `tool_execution_end` event includes:

- `toolCallId`
- `toolName`
- `result` — the tool result (content parts or string)
- `isError`

We can construct the same UI message shape the existing renderer expects.

### Usage

Usage may come from the assistant message object at `message_end`, or from the `agent_end` event. We need to look at the message and extract `usage` to pass to `createUsageBlock`.

## Changes

### 1. Rewrite `src/agent/events.ts`

Replace the custom `EventTypes` enum with a mapper function. Keep the same exported names so the UI imports still work.

```typescript
export enum EventTypes {
  USER_MESSAGE = "USER_MESSAGE",
  RESPONSE_START = "RESPONSE_START",
  REASONING_DELTA = "REASONING_DELTA",
  TEXT_DELTA = "TEXT_DELTA",
  TOOL_CALL = "TOOL_CALL",
  TOOL_RESULT = "TOOL_RESULT",
  RESPONSE_END = "RESPONSE_END",
  ERROR = "ERROR",
}

export function createEvent(type: EventTypes, payload: any) {
  return { type, ...payload };
}

export function mapPiSdkEvent(piEvent: any): { type: EventTypes; [key: string]: any } | null {
  switch (piEvent.type) {
    case "message_update": {
      const assistantEvent = piEvent.assistantMessageEvent;
      if (!assistantEvent) return null;

      if (assistantEvent.type === "text_delta") {
        return createEvent(EventTypes.TEXT_DELTA, {
          part: { type: "text", text: assistantEvent.delta },
        });
      }

      if (assistantEvent.type === "thinking_delta") {
        return createEvent(EventTypes.REASONING_DELTA, {
          part: { type: "thinking", thinking: assistantEvent.delta },
        });
      }

      return null;
    }

    case "message_start":
    case "agent_start":
      return createEvent(EventTypes.RESPONSE_START, { model: piEvent.model });

    case "message_end": {
      const message = piEvent.message;
      return createEvent(EventTypes.RESPONSE_END, {
        message: {
          usage: message?.usage,
          // include other fields if needed by usage block
        },
      });
    }

    case "agent_end": {
      return createEvent(EventTypes.RESPONSE_END, {
        message: {
          usage: piEvent.usage,
        },
      });
    }

    case "tool_execution_start": {
      return createEvent(EventTypes.TOOL_CALL, {
        part: {
          id: piEvent.toolCallId,
          name: piEvent.toolName,
          arguments: piEvent.arguments ?? "",
        },
      });
    }

    case "tool_execution_end": {
      return createEvent(EventTypes.TOOL_RESULT, {
        message: {
          toolCallId: piEvent.toolCallId,
          toolName: piEvent.toolName,
          content: [{ type: "text", text: typeof piEvent.result === "string" ? piEvent.result : JSON.stringify(piEvent.result) }],
          isError: piEvent.isError,
        },
      });
    }

    case "error": {
      return createEvent(EventTypes.ERROR, { message: piEvent.message ?? piEvent.error });
    }

    default:
      return null;
  }
}
```

The exact event shapes depend on the installed pi-sdk version. Inspect the events logged in the main process or check the pi-sdk type definitions. The above is a best-guess based on the documentation.

### 2. Rewrite `src/frontend/sessionRenderer.ts`

Remove the import:

```typescript
// REMOVE
import { startAgentLoop } from '../agent/agent.js'
```

Add the import:

```typescript
import { mapPiSdkEvent, createEvent, EventTypes } from '../agent/events.js';
```

At module initialization, subscribe to pi-sdk events:

```typescript
window.electronAPI.onAgentEvent((piEvent) => {
  const event = mapPiSdkEvent(piEvent);
  if (event) {
    handleAgentEvent(event);
  }
});
```

Replace the `Vim.defineEx("write", "w", ...)` prompt handler:

```typescript
Vim.defineEx("write", "w", async () => {
  setTimeout(async () => {
    const cwdEditor = getCwdEditor();
    const promptEditor = getPromptEditor();

    if (cwdEditor?.hasFocus) {
      // ... existing CWD update logic, but also update the session cwd in pi-sdk
      // For now, we can update state.currentCwd and note that CWD changes
      // require a new session or a separate IPC call.
      const newCwd = cwdEditor.state.doc.toString().trim();
      if (!newCwd) return;
      state.currentCwd.next(newCwd);
      state.isCwdModalOpen.next(false);
      // Optionally: window.electronAPI.updateSessionCwd(newCwd) if we add that IPC
      return;
    }

    if (promptEditor?.hasFocus) {
      const prompt = promptEditor.state.doc.toString().trim();
      if (!prompt || state.isAgentRunning.value()) return;

      promptEditor.dispatch({ changes: { from: 0, to: promptEditor.state.doc.length, insert: '' } });
      state.isAgentRunning.next(true);

      const userMessage = createUserMessage(prompt);
      handleAgentEvent(createEvent(EventTypes.USER_MESSAGE, { message: userMessage }));

      // Create a session if none exists
      if (!state.sessionManager) {
        // Actually, we no longer have a sessionManager in the frontend.
        // We need to create/open a session via IPC first.
        const { path } = await window.electronAPI.createSession({ cwd: state.currentCwd.value() });
        state.currentSession.next(path);
      }

      await window.electronAPI.prompt(prompt);
    }
  }, 10);
});
```

The above is a rough sketch. We need to handle session creation more carefully.

### 3. Update session creation logic

The frontend no longer holds a `SessionManager` object. Instead, it tracks the active session path.

Update `state.ts`:

- Remove `import type { SessionManager } from "../agent/sessionManager.js"`.
- Change `sessionManager: null as SessionManager | null` to `currentSessionPath: reactive('')` or reuse `currentSession`.

In `sessionRenderer.ts`, when the user sends a prompt:

1. If `state.currentSession.value()` is empty, create a new session first:
   ```typescript
   const { path } = await window.electronAPI.createSession({
     cwd: state.currentCwd.value(),
     name: 'untitled', // or derive from first prompt
   });
   state.currentSession.next(path);
   ```
2. Then call `window.electronAPI.prompt(prompt)`.

Remove the `state.currentSession.subscribe(async (path) => { ... SessionManager.load(path) ... })` block. Instead, when the user clicks a session in the list, call `window.electronAPI.openSession(path)` and update `state.currentSession.next(path)`.

### 4. Update `src/frontend/renderer.ts`

Replace the custom session listing with IPC calls:

```typescript
const loadSessionList = async () => {
  sessionListElement.textContent = 'Loading...';
  const sessions = await window.electronAPI.listSessions(state.currentCwd.value());
  renderSessionList(sessionListElement, sessions);
};
```

The `SessionMeta` shape may need to adapt to pi-sdk's session metadata. The pi-sdk `SessionManager.list(cwd)` returns objects with session info. Inspect the actual shape and adjust `readSessionMeta` and `renderSessionList` accordingly.

For `createNewSession`:

```typescript
const createNewSession = async (sessionName) => {
  const cwd = state.currentCwd.value();
  const { path } = await window.electronAPI.createSession({ cwd, name: sessionName });
  state.currentSession.next(path);
  await loadSessionList();
};
```

### 5. Update `src/frontend/state.ts`

```typescript
import { reactive } from "./lib/chowk.js";

export const DEFAULT_CWD = '/Users/aaryan/';

export const state = {
  currentSession: reactive(''),
  isAgentRunning: reactive(false),
  isCwdModalOpen: reactive(false),
  currentCwd: reactive(DEFAULT_CWD),
  currentModel: reactive({ provider: '', id: '' }),
  thinkingMode: reactive('low'),
  renderingStrategy: reactive('MD'),
  availableModels: reactive([]),
};
```

### 6. Update `src/frontend/sessionControls.ts`

- Model dropdown: populate from `state.availableModels` loaded by `window.electronAPI.getAvailableModels()`.
- On model change: `window.electronAPI.setModel({ provider: model.provider, id: model.id })`.
- Thinking toggle: use pi-sdk levels. On change: `window.electronAPI.setThinkingLevel(level)`.
- CWD picker: currently updates local CWD. We may need to create a new session when CWD changes, or add a `setCwd` IPC. For now, just update local state and create a new session on the next prompt if the session path is empty.

### 7. Auto-save

Pi-sdk auto-saves sessions. Remove the `RESPONSE_END` hook that calls `sessionManager.write()` in `sessionRenderer.ts`. The `Ctrl+S` manual save can also be removed or changed to a no-op.

### 8. Error handling

The `ERROR` event should display an error message in the UI. The existing handler just sets `isAgentRunning` to false. Consider adding a visible error message.

## Acceptance Criteria

- `src/frontend/sessionRenderer.ts` no longer imports `../agent/agent.js`.
- `window.electronAPI.onAgentEvent` is subscribed and maps events to `handleAgentEvent`.
- Sending a prompt creates a session via `agent:createSession` if needed, then calls `agent:prompt`.
- The UI displays user messages, streaming assistant text, thinking blocks, tool calls, and tool results.
- `isAgentRunning` correctly reflects agent state.
- `npm run build` succeeds.

## Common Pitfalls

- Pi-sdk `message_update` events may not be neatly grouped into one assistant message. The `message_start` and `message_end` events mark boundaries.
- Tool call deltas may stream during `message_update` before `tool_execution_start`. You may need to buffer the tool call arguments if you want to show streaming arguments.
- The `usage` field shape may differ. Inspect it before passing to `createUsageBlock`.
- CWD changes are tricky because pi-sdk sessions are bound to a cwd at creation. Decide whether changing CWD starts a new session or just affects the next new session.

## Next Phase

Phase 4: Session Format and Persistence — verify that pi-sdk sessions are stored correctly and adapt the session list UI if needed.
