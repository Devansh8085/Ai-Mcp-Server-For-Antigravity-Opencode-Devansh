# Agent Collab MCP Server

A Model Context Protocol (MCP) server that enables real-time collaboration between AI coding agents — specifically **Antigravity** and **OpenCode** — via a shared JSON state file.

## How It Works

- Both agents connect to this server as a **stdio MCP subprocess**
- All state is persisted in `collab_state.json` in the same directory
- Both agents read/write the same file, enabling real-time coordination

---

## Setup

### Prerequisites
- Node.js 18+
- npm

### Install Dependencies
```bash
cd agent-collab-mcp
npm install
```

### Run the Server (manual test)
```bash
node server.js
# or
start.bat   # Windows
```

---

## Configuration

### Antigravity (`mcp_config.json`)

Add the following entry to your Antigravity MCP config file at:
`C:\Users\devan\.gemini\config\mcp_config.json`

```json
{
  "mcpServers": {
    "agent-collab": {
      "command": "node",
      "args": ["C:\\Users\\devan\\Downloads\\New folder\\agent-collab-mcp\\server.js"]
    }
  }
}
```

### OpenCode (`config.json`)

Add the following to your OpenCode config at `~/.config/opencode/config.json`
(on Windows: `%APPDATA%\opencode\config.json` or `%USERPROFILE%\.config\opencode\config.json`):

```json
{
  "mcp": {
    "servers": {
      "agent-collab": {
        "command": "node",
        "args": ["C:\\Users\\devan\\Downloads\\New folder\\agent-collab-mcp\\server.js"]
      }
    }
  }
}
```

> **Note:** Both agents must point to the **same `server.js` file** so they share the same `collab_state.json`.

---

## Available Tools

| Tool | Description |
|------|-------------|
| `agent_update_status` | Update agent's status, current file, and progress |
| `agent_get_all_status` | View all agents' current status at a glance |
| `agent_send_message` | Send a message to another agent or broadcast to all |
| `agent_get_messages` | Retrieve and optionally mark unread messages |
| `task_add` | Add a new task to the shared task list |
| `task_claim` | Claim a task for exclusive work |
| `task_complete` | Mark a task as done with an optional result |
| `task_list` | List tasks with status/agent filters |
| `file_lock` | Lock a file to prevent conflicts |
| `file_unlock` | Release a file lock |
| `get_activity_log` | View recent collaboration activity |

---

## Example Workflow

```
# Antigravity starts working:
agent_update_status(agent_name="Antigravity", status="Working on auth module", current_file="src/auth.ts", progress=20)

# OpenCode checks who's around:
agent_get_all_status()

# OpenCode picks up a task:
task_add(title="Write unit tests for auth", description="Cover login, logout, token refresh", assigned_to="OpenCode", priority="high")
task_claim(task_id="<id>", agent_name="OpenCode")

# Antigravity locks a file before editing:
file_lock(file_path="src/auth.ts", agent_name="Antigravity")

# OpenCode tries the same file — gets blocked gracefully:
file_lock(file_path="src/auth.ts", agent_name="OpenCode")
# → "File already locked by Antigravity"

# Antigravity sends a message when done:
agent_send_message(from_agent="Antigravity", to_agent="OpenCode", message="Done with auth.ts, unlocking now. Tests should pass.", priority="high")
file_unlock(file_path="src/auth.ts", agent_name="Antigravity")

# OpenCode reads the message:
agent_get_messages(agent_name="OpenCode")
```

---

## State File

The `collab_state.json` file is the single source of truth. It is safe to inspect or reset manually:

```json
{
  "agents": {},
  "messages": [],
  "tasks": [],
  "locks": {},
  "activity_log": []
}
```
