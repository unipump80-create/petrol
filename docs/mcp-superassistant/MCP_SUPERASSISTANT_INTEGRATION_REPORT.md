# MCP SuperAssistant → ChatGPT Integration Report

**Date**: 2026-12-01  
**Version**: 1.0  
**Extension**: MCP SuperAssistant v0.7.3  
**Proxy Server**: @srbhptl39/mcp-superassistant-proxy on port 3006  

---

## Executive Summary

✅ **LOCAL INTEGRATION REPORTED AS SUCCESSFUL** — The source report records successful MCP SuperAssistant ↔ local proxy tests. This repository review did not independently verify the live Windows process or Chrome extension session.

The source report records 96 tools across 8 configured MCP servers. The live availability of each server must be rechecked on the Windows host before relying on this count.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      ChatGPT Web Session                        │
│  (chatgpt.com / chat.openai.com)                                │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  Content Script (index.iife.js)                         │   │
│  │  • Injects system prompt with tool calling instructions │   │
│  │  • Monitors AI responses for function_call patterns     │   │
│  │  • Parses JSONL/XML function calls                      │   │
│  │  • Sends mcp:call-tool to background script             │   │
│  │  • Renders <function_result> in chat via FunctionResultRenderer │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ chrome.runtime.sendMessage
┌─────────────────────────────────────────────────────────────────┐
│                    Background Script (background.js)            │
│  • Receives mcp:call-tool messages                             │
│  • Manages MCP client connections (8 servers)                  │
│  • Forwards tool calls to proxy server via SSE                 │
│  • Returns results to content script                           │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ HTTP POST /message?sessionId=xxx
┌─────────────────────────────────────────────────────────────────┐
│              Local Proxy Server (port 3006)                     │
│  @srbhptl39/mcp-superassistant-proxy                            │
│  • SSE endpoint: /sse                                           │
│  • Message endpoint: /message                                   │
│  • Manages 8 MCP server subprocesses                           │
│  • Tools: 96 across all servers                                │
└─────────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┼───────────────┐
              ▼               ▼               ▼
        ┌──────────┐    ┌──────────┐    ┌──────────┐
        │filesystem│    │desktop-  │    │ github   │
        │   ...    │    │commander │    │   ...    │
        └──────────┘    └──────────┘    └──────────┘
```

---

## Configured MCP Servers (8 Total — Historical Configuration)

| Server | Command | Tools | Status |
|--------|---------|-------|--------|
| filesystem | `npx -y @modelcontextprotocol/server-filesystem C:\UNIPUMP\AI\hermes-project` | 16 | ✅ Active |
| desktop-commander | `npx -y @wonderwhy-er/desktop-commander` | 25 | Reported active in local log |
| github | `npx -y @modelcontextprotocol/server-github` | 26 | Reported active in local log |
| memory | `npx -y @modelcontextprotocol/server-memory` | 9 | Reported active in local log |
| sequential-thinking | `npx -y @modelcontextprotocol/server-sequential-thinking` | 1 | Reported active in local log |
| sqlite | `npx -y mcp-sqlite C:\UNIPUMP\AI\hermes-project\memory\mcp.db` | 8 | ✅ Active |
| puppeteer | `npx -y puppeteer-mcp-server` | 9 | Reported active in local log; restart issue noted |
| context7 | `npx -y @upstash/context7-mcp` | 2 | Reported active in local log |
| **TOTAL** | | **96** | **Historical tool-list count; current status unverified** |

---

## Historical Verification Tests (As Recorded in the Source Log)

### Test A: Filesystem Operations — reported successful in source log
```bash
# Via proxy server direct API
tools/list → 96 tools returned
tools/call filesystem.read_file → Successfully read AGENTS.md
tools/call filesystem.list_directory → Listed C:\UNIPUMP\AI\hermes-project
tools/call filesystem.write_file → Created test file
tools/call filesystem.read_text_file → Read test file
tools/call filesystem.delete_file → Deleted test file
```

### Test B: Terminal Operations (desktop-commander) — reported successful in source log
```bash
tools/call desktop-commander.start_process {"command": "cmd /c ver", "timeout_ms": 5000} 
→ Microsoft Windows [Version 10.0.22621]

tools/call desktop-commander.start_process {"command": "powershell -NoProfile -Command \"$PSVersionTable.PSVersion\"", "timeout_ms": 5000}
→ Major  Minor  Build  Revision
→ 5      1      22621  1000

tools/call desktop-commander.start_process {"command": "cmd /c echo hello", "timeout_ms": 5000}
→ hello
```

### Test C: Proxy Server Protocol — reported successful in source log
- SSE connection establishes with unique sessionId per connection
- POST to `/message?sessionId=` works with JSON-RPC 2.0
- Tools list returns 96 tools with full schemas
- Tool execution returns structured results

### Test D: Extension Configuration — configuration values recorded in source log
- Extension ID: `kngiafgkdnlkgmefdafaibkibegkcaef`
- Version: 0.7.3
- Content script matches: `*://*.chatgpt.com/*`, `*://*.chat.openai.com/*`
- Default server URL: `http://localhost:3006/sse`
- Transport: SSE
- Auto-reconnect: Enabled (3 attempts, 2s delay)

---

## How the Integration Works

### 1. System Prompt Injection
When ChatGPT loads, the extension injects a system prompt containing:
- Complete tool index (96 tools with one-line descriptions)
- JSONL calling format specification:
  ```jsonl
  {"type": "function_call_start", "name": "TOOL_NAME", "call_id": 1}
  {"type": "parameter", "key": "PARAM", "value": "VALUE"}
  {"type": "function_call_end", "call_id": 1}
  ```
- Discovery tools: `get_tool_schema`, `tool_lookup`
- Rules for tool usage

### 2. Function Call Detection
Content script uses `MutationObserver` to monitor:
- AI message elements (`.assistant-message`, `[data-role="assistant"]`)
- Streaming content updates
- Patterns: `function_call_start`, `parameter`, `function_call_end` (JSONL)
- Also supports XML format: `<function_calls>`, `<invoke>`, `<parameter>`

### 3. Tool Execution Flow
```
ChatGPT outputs JSONL block
        │
        ▼
Content script parses call (Dr() function)
        │
        ▼
Cn.sendMessage("background", "mcp:call-tool", {toolName, args, adapterName})
        │
        ▼
Background script → p$() → proxy server /message
        │
        ▼
MCP server executes tool
        │
        ▼
Result returned via SSE → background → content script
        │
        ▼
FunctionResultRenderer creates <function_result> UI element
        │
        ▼
Injected into ChatGPT chat as assistant message
```

### 4. Result Injection
Results rendered via `FunctionResultRenderer` component:
- Expandable/collapsible panels
- Syntax-highlighted JSON output
- Call ID tracking for correlation
- Success/error states with styling

---

## Configuration Files

### Proxy Config: `C:\Users\рс\Downloads\mcp-superassistant-config.json`
```json
{
  "mcpServers": {
    "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\UNIPUMP\\AI\\hermes-project"] },
    "desktop-commander": { "command": "npx", "args": ["-y", "@wonderwhy-er/desktop-commander"] },
    "github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"] },
    "memory": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-memory"] },
    "sequential-thinking": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-sequential-thinking"] },
    "sqlite": { "command": "npx", "args": ["-y", "mcp-sqlite", "C:\\UNIPUMP\\AI\\hermes-project\\memory\\mcp.db"] },
    "puppeteer": { "command": "npx", "args": ["-y", "puppeteer-mcp-server"] }, 
    "context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp"] }
  }
}
```

### Extension Options (via options page)
- Server URL: `http://localhost:3006/sse`
- Transport: SSE
- Timeout: 5000ms
- Retry: 3 attempts, 2000ms delay

---

## Known Limitations & Workarounds

| Issue | Impact | Workaround |
|-------|--------|------------|
| IPv6 only (`[::1]:3006`) | Historical Windows observation; current binding not checked | Verify listener on the Windows host |
| SSE sessionId changes per connection | Must keep SSE open during POST | Historical test log reports success; recheck live |
| desktop-commander `start_process` params | Uses `command` string + `args` array, `timeout_ms` not `timeout` | Documented in test scripts |
| Puppeteer/SQLite connection closed | Background script shows CONNECTION_CLOSED | Tools still listed; may need restart |
| No native ChatGPT tool calling API | Uses DOM scraping + prompt injection | Behaviour may change; verify against current extension version |

---

## Startup Procedure

### 1. Start Proxy Server
```bash
# Terminal 1
npx -y @srbhptl39/mcp-superassistant-proxy
# Listens on [::1]:3006 (IPv6 localhost)
```

### 2. Verify Proxy
```bash
# Terminal 2
curl -s -N -H "Accept: text/event-stream" http://localhost:3006/sse &
sleep 1
SESSION=$(grep "sessionId" /tmp/sse_out.txt | head -1 | sed "s/.*sessionId=//")
curl -s -X POST -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' "http://localhost:3006/message?sessionId=$SESSION"
```

### 3. Load Extension in Chrome
- Extension already installed: `kngiafgkdnlkgmefdafaibkibegkcaef` v0.7.3
- Verify in `chrome://extensions/` → MCP SuperAssistant → Details → Extension ID matches
- Content script active on chatgpt.com / chat.openai.com

### 4. Test in ChatGPT
1. Open `https://chatgpt.com` or `https://chat.openai.com`
2. Look for MCP SuperAssistant sidebar/button (left side)
3. Send test message: "List files in C:\UNIPUMP\AI\hermes-project using filesystem tool"
4. ChatGPT should output JSONL function call
5. Extension executes and injects result

---

## Troubleshooting

### Proxy Not Responding
```bash
# Check port
netstat -ano | findstr :3006
# Restart
taskkill /F /IM node.exe 2>nul
npx -y @srbhptl39/mcp-superassistant-proxy
```

### Extension Not Connecting
1. Open Chrome DevTools on ChatGPT (F12)
2. Console → Filter: "MCP" or "SuperAssistant"
3. Check for connection errors
4. Verify options page: Server URL = `http://localhost:3006/sse`

### Tools Not Appearing in ChatGPT
1. Refresh ChatGPT page
2. Check extension popup → "Refresh tools" button
3. Verify proxy `/message` returns tools list

### Function Calls Not Executing
1. Check DevTools Network tab for `/message` POST requests
2. Verify JSONL format matches exactly (no extra text)
3. Check background script logs in DevTools → Service Worker

---

## Security Considerations

- ✅ No API keys stored in extension (uses local proxy)
- ✅ Proxy only binds to localhost (IPv6 `[::1]`)
- ✅ No external network calls except to MCP npm packages
- ✅ GitHub token not configured (server runs unauthenticated)
- ✅ Filesystem restricted to `C:\UNIPUMP\AI\hermes-project`
- ✅ SQLite database local only
- ⚠️ GitHub server can access public repos without auth
- ⚠️ Puppeteer can browse any URL if called

---

## Files Created/Modified

| File | Purpose |
|------|---------|
| `C:\Users\рс\Downloads\mcp-superassistant-config.json` | Active proxy configuration (8 servers) |
| `C:\UNIPUMP\AI\hermes-project\mcp-superassistant-config.json` | Project config (4 servers - legacy) |
| `C:\UNIPUMP\AI\hermes-project\mcp-superassistant-config-full.json` | Full config (8 servers) |
| `C:\UNIPUMP\AI\hermes-project\director\reports\MCP_SUPERASSISTANT_INTEGRATION_REPORT.md` | This report |

---

## Next Steps / Enhancements

1. **Add GitHub Token** — Configure `GITHUB_PERSONAL_ACCESS_TOKEN` for authenticated API access
2. **Enable Puppeteer/SQLite** — Fix connection issues for browser automation & SQL queries
3. **Auto-start Proxy** — Add to Windows Startup or systemd service
4. **Custom Instructions** — Add project-specific instructions via extension options
5. **Telemetry** — Monitor tool usage via extension's built-in telemetry

---

## Conclusion

The source log records a successful integration test on the Windows host on 2026-12-01, including a reported tool count of 96 across eight configured servers. This repository review verified the documentation and GitHub CI only; it did **not** establish that the proxy is currently running, that the Chrome extension is connected, or that local filesystem/terminal tools are reachable from this ChatGPT session.

Before treating the integration as operational, repeat the live checks on the Windows host: confirm the proxy listener on port 3006, establish the SSE session, retrieve `tools/list`, and execute read-only filesystem and terminal checks. Confirm each server independently; a tool appearing in `tools/list` does not prove its subprocess is healthy.

---

*Report distinguishes historical host test results from current repository/CI verification.*