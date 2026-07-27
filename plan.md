# Plan: Rewrite Backend to Use pi-sdk

This is the high-level plan. Detailed phase guides are in the `plan/` directory.

## Decisions

| Area | Decision |
|------|----------|
| Integration | Full SDK in Electron main process |
| Sessions | Start fresh with pi-sdk JSONL tree format; old `~/.llm_sessions/` files remain legacy |
| Custom tools | Drop `render-html` and `render-interactive-question` for now |
| Built-in tools | Enable `read`, `write`, `edit`, `grep`, `find`, `ls` — no `bash` |
| Auth | Use pi-sdk standard `~/.pi/agent/auth.json` |
| Models | Use pi-sdk built-in model registry via `ModelRuntime.getAvailable()` |
| Resources | Use `DefaultResourceLoader` with standard pi discovery; move system prompt to `~/.pi/agent/SYSTEM.md` or `<cwd>/.pi/SYSTEM.md` |
| Frontend | Keep existing UI look and components; rewrite event handling to consume pi-sdk native events |
| Session API | Use simple `createAgentSession()` single-session lifecycle |
| Compaction | Use pi-sdk defaults; tune later via settings |
| Thinking levels | Use pi-sdk levels: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |

## Phases

1. **[Phase 1: Foundation and Cleanup](plan/phase-1-foundation-cleanup.md)** — Install pi-sdk, delete legacy agent files, create `~/.pi/agent/SYSTEM.md`.
2. **[Phase 2: Main Process SDK Bridge](plan/phase-2-main-process-bridge.md)** — Build the main-process bridge with `AgentSession`, register IPC handlers, update preload.
3. **[Phase 3: Frontend Event Migration](plan/phase-3-frontend-event-migration.md)** — Rewrite frontend to use IPC, map pi-sdk events to UI events.
4. **[Phase 4: Session Format and Persistence](plan/phase-4-session-format-persistence.md)** — Verify pi-sdk session storage and adapt session list UI.
5. **[Phase 5: Tools and Permissions](plan/phase-5-tools-permissions.md)** — Confirm built-in tools work, verify `bash` is disabled.
6. **[Phase 6: Build, Test, and Polish](plan/phase-6-build-test-polish.md)** — Fix build issues, run smoke tests, clean up dead code, update docs.

## Out of Scope

- `render-html` and `render-interactive-question` custom tools.
- `bash` tool.
- Advanced session forking/branching UI (pi-sdk supports it; simple session lifecycle for now).
- Custom permission gate UI.
- Compaction tuning (use defaults).

## Open Questions for Later

- Should we add a settings UI for auth and model selection?
- Should we add session forking/new-session UI beyond simple creation?
- Should we add a button to open legacy `~/.llm_sessions/` files read-only?
- Should we expose the `steer` / `followUp` message queueing in the UI, or keep simple single-prompt behavior?
