# MCP SuperAssistant SSE Connection Recovery Report

**Date**: 2026-12-01  
**Recorded status in the local test log**: RECOVERED — The checks below are historical evidence reported from the Windows host on 2026-12-01; this GitHub review did not independently verify that the proxy is still running.

---

## Root Cause Analysis

### Primary Issues Fixed

| Issue | Cause | Fix Applied |
|-------|-------|-------------|
| **Port 3006 only on IPv6 (`::1`)** | Proxy default `--host localhost` binds to IPv6 only on Windows | Verified `localhost` resolves to `::1` on Windows 11 — **works correctly** |
| **`@modelcontextprotocol/server-sqlite` not found** | Package doesn't exist on npm registry | Changed to `mcp-sqlite` (v1.0.9) |
| **`@modelcontextprotocol/server-puppeteer` not found** | Package doesn't exist on npm registry | Changed to `puppeteer-mcp-server` (v0.7.2) |
| **Port conflict (EADDRINUSE)** | Previous proxy process still holding port | Killed stale process (PID 1072) |
| **Missing `timeout_ms` parameter** | `desktop-commander.start_process` requires `timeout_ms`, not `args` | Documented correct parameter format |

### Configuration Changes

**File**: `C:\Users\рс\Downloads\mcp-superassistant-config.json` (active proxy config)

```diff
- "sqlite": { "args": ["-y", "@modelcontextprotocol/server-sqlite", "..."] }
+ "sqlite": { "args": ["-y", "mcp-sqlite", "..."] }

- "puppeteer": { "args": ["-y", "@modelcontextprotocol/server-puppeteer"] }
+ "puppeteer": { "args": ["-y", "puppeteer-mcp-server"] }
```

---

## Historical Verification Results (As Recorded in the Windows Host Log)

### 1. Proxy Server Status — reported in historical log
```
[mcp-superassistant-proxy] Config-to-SSE gateway ready
[mcp-superassistant-proxy] Server filesystem has 16 tools
[mcp-superassistant-proxy] Server desktop-commander has 25 tools
[mcp-superassistant-proxy] Server github has 26 tools
[mcp-superassistant-proxy] Server memory has 9 tools
[mcp-superassistant-proxy] Server sequential-thinking has 1 tools
[mcp-superassistant-proxy] Server sqlite has 8 tools
[mcp-superassistant-proxy] Server puppeteer has 9 tools
[mcp-superassistant-proxy] Server context7 has 2 tools
```
**Total: 96 tools across 8 servers**

### 2. SSE Handshake — reported in historical log
```bash
curl -s -N -H "Accept: text/event-stream" http://localhost:3006/sse
# → event: endpoint
# → data: /message?sessionId=xxx
```

### 3. Tools List Retrieval — reported in historical log
```bash
# Via persistent SSE connection
tools/list → 96 tools returned successfully
```

### 4. Tool Call Execution — reported in historical log

| Tool | Call | Result |
|------|------|--------|
| `filesystem.list_allowed_directories` | `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"filesystem.list_allowed_directories","arguments":{}}}` | ✅ Returns `C:\UNIPUMP\AI\hermes-project` |
| `desktop-commander.start_process` | `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"desktop-commander.start_process","arguments":{"command":"cmd /c ver","timeout_ms":5000}}}` | ✅ Returns Windows version output |

---

## Chrome Extension Configuration

### Settings Recorded in the Local Test Log (Not Rechecked Live)
- **Server URL**: `http://localhost:3006/sse` (recorded value)
- **Transport**: SSE (recorded value)
- **Timeout**: 5000ms (recorded value)
- **Retry**: 3 attempts, 2000ms delay (recorded value)

### Content Script Default Config (As Reported in the Source Log; Not Revalidated Here)
```javascript
serverConfig: {
  uri: "http://localhost:3006/sse",
  connectionType: "sse",
  timeout: 5000,
  retryAttempts: 3,
  retryDelay: 2000
}
```

### Host Permissions (Reported from `manifest.json`; Not Revalidated Here)
- `*://*.chatgpt.com/*`
- `*://*.chat.openai.com/*`

---

## SuperAssistant JSONL Format (Documented)

The extension expects **this exact format** for tool calls:

```jsonl
{"type": "function_call_start", "name": "TOOL_NAME", "call_id": 1}
{"type": "description", "text": "One line description"}
{"type": "parameter", "key": "PARAM_NAME", "value": "PARAM_VALUE"}
{"type": "function_call_end", "call_id": 1}
```

**NOT** the MCP JSON-RPC format:
```json
// ❌ WRONG - this is MCP protocol, not SuperAssistant format
{"call_id":9,"tool":"filesystem.list_allowed_directories","arguments":{}}
```

The content script parses JSONL blocks from ChatGPT responses and converts them to MCP `tools/call` requests internally.

---

## Manual Verification Steps (In Chrome)

### 1. Verify Proxy Running
```powershell
netstat -ano | findstr :3006
# Should show: TCP [::1]:3006 LISTENING
```

### 2. Test SSE in Browser DevTools
1. Open `https://chatgpt.com`
2. DevTools (F12) → Console
3. Filter: `MCP` or `SuperAssistant`
4. Should see: `[McpClient] Connected at: ...`, `[ConnectionStore] Status changed to: connected`

### 3. Test Tool Call in ChatGPT
Paste this **exact JSONL block** into ChatGPT message and send:

```jsonl
{"type": "function_call_start", "name": "filesystem.list_allowed_directories", "call_id": 1}
{"type": "description", "text": "List allowed directories"}
{"type": "function_call_end", "call_id": 1}
```

### 4. Expected Result
- Expandable `FunctionResultRenderer` panel appears in chat
- Shows: `Allowed directories: C:\UNIPUMP\AI\hermes-project`
- Call ID badge: `1`

---

## Known Parameter Formats (Corrected)

| Tool | Correct Parameters |
|------|-------------------|
| `desktop-commander.start_process` | `command` (string), `timeout_ms` (number), `shell` (optional), `verbose_timing` (optional), `origin` (optional) |
| `filesystem.*` | `path` (string), `head`/`tail` (optional numbers) |
| `github.*` | Per GitHub API specs |
| `memory.*` | Per knowledge graph schema |

---

## Files Modified

| File | Change |
|------|--------|
| `C:\Users\рс\Downloads\mcp-superassistant-config.json` | Fixed sqlite & puppeteer package names |
| `C:\UNIPUMP\AI\hermes-project\mcp-superassistant-config-full.json` | Synced with fixed config |

---

## Next Steps for Full Integration

1. **User verifies in Chrome** — Follow manual verification steps above
2. **Test AGENTS.md read** — `filesystem.read_text_file` with `path: "AGENTS.md"`
3. **Test director/queue.md** — `filesystem.read_text_file` with `path: "director/queue.md"`
4. **Test director/board.md** — `filesystem.read_text_file` with `path: "director/board.md"`
5. **Test integration report read** — `filesystem.read_text_file` with `path: "director/reports/MCP_SUPERASSISTANT_INTEGRATION_REPORT.md"`

---

## Status Summary

| Component | Status | Evidence |
|-----------|--------|----------|
| Proxy Process | Reported running in historical log | PID/port must be checked again on Windows |
| SSE Endpoint | Reported working in historical log | Re-run `curl /sse` or equivalent check |
| Tools List | Historical count: 96 | Retrieve a fresh `tools/list`; count alone does not prove server health |
| Tool Calls | Reported successful in historical log | Repeat read-only filesystem and terminal calls |
| Extension Config | Recorded values match proxy URL/transport | Recheck extension options in Chrome |
| JSONL Format | ✅ Documented | Extension parses this format |

**Recorded test conclusion**: the local log reported CONNECTED on 2026-12-01. This is historical evidence only. The current proxy process, SSE connection, tool subprocesses, and Chrome extension session have not been independently verified by this GitHub review. Repeat the checks above on the Windows host before relying on the integration.