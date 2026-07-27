# Phase 4: Session Format and Persistence

## Goal

Verify that pi-sdk sessions are created, persisted, and listed correctly in the new storage location. Adapt the session list UI if the metadata shape differs from pi-sdk's `SessionManager.list()` output.

At the end of this phase the app should reliably create new sessions, open old sessions, and display them in the sidebar grouped by workspace/project.

## Context

Previously, sessions were stored as flat JSONL in `~/.llm_sessions/` with a custom header:

```jsonl
{"type":"session","id":"...","timestamp":...,"cwd":"..."}
{"type":"message","role":"system",...}
{"type":"message","role":"user",...}
```

Pi-sdk uses a tree-structured JSONL format in `~/.pi/agent/sessions/` (by default). Sessions are stored per project/cwd, and each entry has `id` and `parentId` for branching.

We are "starting fresh" — old sessions remain as legacy files and are not migrated. The new session directory is managed entirely by pi-sdk.

## What you need to know

### Pi-sdk session storage

`SessionManager.create(cwd)` returns a session manager that writes to a path under `~/.pi/agent/sessions/` derived from the cwd.

`SessionManager.list(cwd)` returns session metadata for that project.

`SessionManager.listAll()` returns metadata for all sessions.

The exact metadata shape depends on the pi-sdk version. It typically includes fields like:

- `id`
- `file` or `path`
- `cwd`
- `createdAt` or `timestamp`
- `name` or `displayName`
- `updatedAt`

Inspect the output by logging it from the main process.

### Session file format

A pi-sdk session file looks like:

```jsonl
{"type":"session","id":"...","timestamp":...,"cwd":"..."}
{"type":"entry","id":"...","parentId":"...","role":"system",...}
{"type":"entry","id":"...","parentId":"...","role":"user",...}
{"type":"entry","id":"...","parentId":"...","role":"assistant",...}
```

You do not need to parse this yourself. The frontend only needs metadata from `listSessions()` and the renderer displays messages from pi-sdk events.

### Workspace grouping

The existing sidebar groups sessions by `cwd`. We will keep that logic but adapt it to the pi-sdk metadata shape.

## Changes

### 1. Verify `SessionManager.list()` shape

In `src/main/agentBridge.ts`, log the output of `listSessions`:

```typescript
export async function listSessions(cwd: string) {
  const sessions = await SessionManager.list(cwd);
  console.log("Sessions:", JSON.stringify(sessions, null, 2));
  return sessions;
}
```

Run the app, check the main process console, and note the field names.

### 2. Adapt `src/frontend/renderer.ts` session metadata

Update the `SessionMeta` interface to match pi-sdk output:

```typescript
interface SessionMeta {
  id: string;
  path: string;
  name: string;
  cwd: string;
  createdAt: number;
  updatedAt?: number;
}
```

If pi-sdk uses different field names, adjust accordingly.

### 3. Update `readSessionMeta` or `renderSessionList`

If `listSessions` already returns metadata, we can simplify `renderer.ts`:

```typescript
const loadSessionList = async () => {
  sessionListElement.textContent = 'Loading...';
  const sessions = await window.electronAPI.listSessions(state.currentCwd.value());
  renderSessionList(sessionListElement, sessions);
};
```

If `listSessions` returns raw session objects, map them to `SessionMeta` in the main process or in the frontend.

### 4. Update `createNewSession` in the frontend

When creating a new session, pass the current CWD. The name can be derived from the first user prompt or a default.

```typescript
const createNewSession = async (sessionName) => {
  const cwd = state.currentCwd.value();
  const { path } = await window.electronAPI.createSession({ cwd, name: sessionName });
  state.currentSession.next(path);
  await loadSessionList();
};
```

### 5. Handle session open

When a session item is clicked:

```typescript
const sessionItem = dom(['li.session-item', {
  'data-path': session.path,
  onclick: async () => {
    state.currentSession.next(session.path);
    await window.electronAPI.openSession(session.path);
  },
}, ...]);
```

The frontend does not need to load messages from disk. The main process opens the session and the message history is streamed back as events when the next prompt is sent. If you want to display history on open, pi-sdk events may include existing messages via `agent_end` or `message_end` events, or you may need to request a replay.

If the history is not automatically displayed, we may need to add an IPC call to fetch messages from the main process and render them. Document this in the next phase if needed.

### 6. Handle CWD changes

When the user changes CWD in the modal:

- Update `state.currentCwd`.
- If the current session is active, the session is tied to the old CWD. The new CWD applies to the next new session.
- Optionally, `continueRecentSession(newCwd)` to switch to the most recent session for that project.

Add a helper:

```typescript
state.currentCwd.subscribe(async (cwd) => {
  await loadSessionList();
});
```

### 7. Verify session persistence

Steps:

1. Create a new session.
2. Send a prompt.
3. Wait for the response.
4. Quit the app.
5. Restart the app.
6. Click the session in the list.
7. Send another prompt.
8. Verify the agent has the previous context.

### 8. Delete `~/.llm_sessions/` references

If `src/frontend/renderer.ts` still references `~/.llm_sessions/`, remove that constant. Replace with `state.currentCwd` or leave session discovery to pi-sdk.

### 9. Clean up session metadata loading

The existing `readFirstNLines` logic for reading the first line of a session file is no longer needed for session listing because `SessionManager.list()` provides metadata. Keep the `readFirstNLines` fs IPC only if it is used elsewhere.

## Acceptance Criteria

- New sessions are created in `~/.pi/agent/sessions/`.
- The session list displays correctly grouped by CWD/project.
- Opening a session loads the pi-sdk session in the main process.
- Sending prompts after reopening a session retains context.
- Old `~/.llm_sessions/` files are ignored by the new session list.

## Common Pitfalls

- Pi-sdk may create sessions in a subdirectory structure based on cwd. The sidebar grouping logic must match.
- The `name` field may be auto-generated or not present. If missing, derive the name from the file path.
- Session metadata may not include the full `path`. If it only returns an `id`, you may need to call `SessionManager.list()` and store the path separately.

## Next Phase

Phase 5: Tools and Permissions — confirm the enabled tools work, verify no `bash` access, and document tool behavior.
