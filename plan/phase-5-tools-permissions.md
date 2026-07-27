# Phase 5: Tools and Permissions

## Goal

Confirm that the enabled built-in tools (`read`, `write`, `edit`, `grep`, `find`, `ls`) work correctly through the pi-sdk. Verify that `bash` is disabled. Ensure tool calls and results display correctly in the UI.

At the end of this phase the agent should be able to read files, list directories, and modify files via the built-in tools without exposing shell execution.

## Context

Previously, the app had custom tools defined in `src/agent/tools.js`:

- `read`
- `write`
- `list` (directory listing)
- `append`
- `replace` (search/replace)
- `render-html`
- `render-interactive-question`

These are now replaced by pi-sdk built-in tools. We are not using `append`, `render-html`, or `render-interactive-question` in this rewrite.

Pi-sdk built-in tools:

- `read` — read a file.
- `write` — write a file.
- `edit` — search/replace within a file.
- `grep` — search file contents.
- `find` — find files by path.
- `ls` — list directory contents.
- `bash` — execute shell commands (disabled in this configuration).

## What you need to know

### Tool enablement

In `createAgentSession`, the `tools` option is an allowlist:

```typescript
const { session } = await createAgentSession({
  sessionManager,
  modelRuntime,
  tools: ["read", "write", "edit", "grep", "find", "ls"],
});
```

If `tools` is omitted, pi-sdk uses its default set, which includes `bash`. We must explicitly pass the list to exclude `bash`.

### Tool event flow

When the model calls a tool, pi-sdk emits:

1. `message_update` with `tool_call_delta` (streaming tool call arguments).
2. `tool_execution_start` with `toolCallId`, `toolName`, `arguments`.
3. `tool_execution_update` (for streaming tools like `bash`; probably not relevant for file tools).
4. `tool_execution_end` with `toolCallId`, `toolName`, `result`, `isError`.

Our frontend event mapping from Phase 3 turns `tool_execution_start` into `TOOL_CALL` and `tool_execution_end` into `TOOL_RESULT`.

### Tool result display

The existing `createToolCallResult` expects a `ToolResultMessage`-like object:

```typescript
{
  toolCallId: string,
  toolName: string,
  content: [{ type: "text", text: string }],
  isError: boolean,
}
```

The mapper in Phase 3 builds this from the pi-sdk `tool_execution_end` event.

### File paths

Pi-sdk tools resolve relative paths against the session cwd. The CWD is set when creating the session. If the user changes CWD in the UI, it only affects the next session.

### `edit` vs `replace`

Your old `replace` tool took an array of `{ search_string, replace_string }` changes. Pi-sdk's `edit` tool does something similar. The model will use `edit` instead.

## Changes

### 1. Verify `tools` list in `src/main/agentBridge.ts`

Ensure every session is created with:

```typescript
tools: ["read", "write", "edit", "grep", "find", "ls"],
```

There should be no `"bash"` in the list.

### 2. Test each tool

Create a small test project and ask the agent to perform these tasks:

1. **Read**: "Read the file `src/main.js` and summarize it."
2. **List**: "List all files in the current directory."
3. **Write**: "Create a file `test.txt` with the content 'hello'."
4. **Edit**: "Change 'hello' to 'world' in `test.txt`."
5. **Grep**: "Search for 'function' in the src directory."
6. **Find**: "Find all `.ts` files in the project."

Verify each tool call appears in the UI and the result is correct.

### 3. Verify `bash` is disabled

Ask the agent: "Run `ls -la` in the terminal."

The model should not be able to call `bash`. It may complain that the tool is unavailable, or it may attempt to use `ls` instead.

### 4. Fix tool result rendering if needed

If tool results do not display correctly:

- Check the `tool_execution_end` event shape in the main process.
- Update the mapper in `src/agent/events.ts`.
- Check that `createToolCallResult` in `src/frontend/toolCallRenderer.ts` handles the mapped shape.

### 5. Handle tool errors

If `isError` is true, the UI should show an error state. The existing renderer may already handle this. If not, add visual styling.

### 6. Consider read-only mode

If you want a read-only mode in the future, you can create a separate session with:

```typescript
tools: ["read", "grep", "find", "ls"],
```

Not needed for this rewrite, but document it in the code comments.

### 7. Document tool behavior

Add a note in `README.md`:

```markdown
## Tools

The agent has access to these tools:

- `read` — read a file
- `write` — write a file
- `edit` — search and replace in a file
- `grep` — search file contents
- `find` — find files
- `ls` — list directory contents

`bash` is disabled for safety.
```

## Acceptance Criteria

- `tools` list includes only `read`, `write`, `edit`, `grep`, `find`, `ls`.
- The agent can successfully read, list, write, edit, grep, and find files.
- `bash` is not available to the agent.
- Tool calls and results render correctly in the UI.
- Tool errors are visible.

## Common Pitfalls

- If `tools` is omitted, pi-sdk may default to including `bash`. Always pass the explicit list.
- Some models may not use the `edit` tool correctly and instead try to use `write` for small changes. This is expected.
- The `edit` tool may require the search string to match exactly, including whitespace. The model will handle this, but failures may be visible.

## Next Phase

Phase 6: Build, Test, and Polish — run the full app, fix build issues, clean up dead code, and update documentation.
