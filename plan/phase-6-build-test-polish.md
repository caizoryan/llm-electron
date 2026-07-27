# Phase 6: Build, Test, and Polish

## Goal

Run the full application end-to-end, fix any remaining build/runtime issues, remove dead code, update documentation, and ensure the rewrite is stable.

At the end of this phase the app should be usable for daily coding work with pi-sdk as the backend.

## Context

After Phases 1–5, the app has:

- Pi-sdk installed in the main process.
- A main-process agent bridge exposing IPC methods.
- A frontend that consumes pi-sdk events and maps them to the existing UI.
- Sessions stored in pi-sdk format under `~/.pi/agent/sessions/`.
- Built-in tools enabled without `bash`.

This phase is about integration testing, cleanup, and documentation.

## What you need to know

### Build pipeline

The project uses:

- `npm run build` — `copy` + `tsc`.
- `npm run watch` — `node watch.js`.
- `npm run start` — `electron .`.

The TypeScript compiler needs to cover all `.ts` files in `src/`. The main-process bridge is in `src/main/agentBridge.ts`, and the frontend code is in `src/frontend/`.

### Watch mode

If `watch.js` only watches `src/frontend/`, update it to also watch `src/main/` so main-process changes trigger a rebuild.

### Electron preload

The `preload.js` path is resolved relative to `main.js`. Make sure the built `preload.js` is at the expected location. If `tsc` outputs `dist/preload.js` and `dist/main/main.js`, update `main.js` to load from the correct path.

### Dead code to remove

- `src/agent/sessionFormat.ts` if not needed.
- `src/agent/events.ts` if fully replaced (but likely kept as mapper).
- Any frontend code that references deleted files.
- `src/frontend/lib/` custom tools if they were only for `render-html` / `render-interactive-question` (not needed; keep CodeMirror, dom, chowk, markdown, prism).

## Changes

### 1. Fix build errors

Run:

```bash
npm run build
```

Fix any TypeScript errors, especially:

- Missing imports in `src/frontend/sessionRenderer.ts`.
- Type mismatches in `src/main/agentBridge.ts`.
- `window.electronAPI` type mismatches.

### 2. Update `watch.js`

If it only watches `src/frontend/`, update it to watch `src/main/` as well. The exact change depends on the current `watch.js` content.

### 3. Verify `main.js` preload path

Ensure `main.js` loads `preload.js` from the correct location. If the build outputs to `dist/preload.js`, use:

```javascript
preload: path.join(__dirname, 'preload.js')
```

If the build output structure changed, adjust accordingly.

### 4. Run end-to-end smoke tests

Test checklist:

- [ ] App starts without errors.
- [ ] Session list loads.
- [ ] Create a new session.
- [ ] Send a simple prompt (no tools): "Say hello."
- [ ] Send a prompt that uses `read`: "Read `package.json` and summarize it."
- [ ] Send a prompt that uses `ls`: "List files in the current directory."
- [ ] Send a prompt that uses `write`: "Create a file `test-output.txt` with content 'test'."
- [ ] Send a prompt that uses `edit`: "Replace 'test' with 'updated' in `test-output.txt`."
- [ ] Switch models using the dropdown.
- [ ] Switch thinking levels using the dropdown.
- [ ] Close and reopen the app.
- [ ] Reopen the previous session and continue the conversation.
- [ ] Verify tool calls and results display correctly.
- [ ] Verify `bash` is not available (ask the agent to run a shell command).

### 5. Fix UI regressions

If any of these break, fix them:

- CodeMirror prompt editor not focusing or not submitting.
- Session list not updating after creating a session.
- Active session highlight not working.
- Markdown rendering broken.
- Code blocks in messages not styled correctly.
- Sidebar toggle (`Ctrl/Cmd+E`) broken.

### 6. Clean up dead code

Delete files that are no longer used:

- `src/agent/sessionFormat.ts` if fully replaced.
- `src/frontend/archive.ts` if it was only for old tool handling.
- Any unused frontend modules.

If unsure, move to a `legacy/` folder instead of deleting.

### 7. Update `README.md`

Rewrite sections:

- What the app is.
- How to install dependencies.
- How to configure `~/.pi/agent/auth.json`.
- How to run the app.
- Available tools and limitations.
- Where sessions are stored.

### 8. Update `package.json` if needed

- Ensure `@earendil-works/pi-coding-agent` is in dependencies.
- Ensure TypeScript and Electron versions are compatible.
- Remove any unused dependencies.

### 9. Add a `.gitignore` entry for local pi config if needed

`~/.pi/agent/` is in the home directory, not the project directory, so it is not in git. But if the project creates a local `.pi/` directory, add it to `.gitignore`.

### 10. Document known limitations

Add to `README.md` or a `KNOWN_ISSUES.md`:

- Custom `render-html` and `render-interactive-question` tools are removed.
- `bash` tool is disabled.
- Old `~/.llm_sessions/` files are not loaded.
- Compaction uses pi-sdk defaults.

### 11. Optional: Add a simple settings UI

If configuring auth.json is painful, consider adding a small UI in the app to set the API key and write it to `~/.pi/agent/auth.json`. This is out of scope for the initial rewrite but can be added as a follow-up.

### 12. Optional: Add legacy session importer

If you want to load old `~/.llm_sessions/` files, add a one-time import function. Out of scope for now.

## Acceptance Criteria

- `npm run build` succeeds with no errors.
- `npm run start` launches the app.
- New sessions can be created and persisted.
- Prompts stream responses and tool calls correctly.
- Sessions reload after app restart.
- Model and thinking level selection work.
- `README.md` is updated.
- Dead code is removed or moved to `legacy/`.

## Common Pitfalls

- Electron's preload context must not import Node modules. Keep pi-sdk in the main process.
- `main.js` and `preload.js` paths must match the build output structure.
- TypeScript types for `window.electronAPI` may drift from the actual preload API. Keep them in sync.
- Pi-sdk event shapes may differ from the documentation. Log events during development and adjust the mapper.

## Completion

After Phase 6, the rewrite is complete. Future work (forking, permissions UI, custom tools, etc.) can be built on top of the pi-sdk foundation.
