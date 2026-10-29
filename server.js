import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.resolve(__dirname, "collab_state.json");

const DEFAULT_STATE = {
  agents: {},
  messages: [],
  tasks: [],
  locks: {},
  activity_log: [],
};

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, "utf-8");
      return JSON.parse(raw);
    }
  } catch (e) {
    // fall through to default
  }
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf-8");
}

function logActivity(state, agent, action, details) {
  const entry = {
    timestamp: new Date().toISOString(),
    agent,
    action,
    details,
  };
  state.activity_log.unshift(entry);
  if (state.activity_log.length > 100) {
    state.activity_log = state.activity_log.slice(0, 100);
  }
}

const server = new McpServer({ name: "agent-collab", version: "1.0.0" });

// 1. agent_update_status
server.tool(
  "agent_update_status",
  "Update an agent's current status, file, and progress",
  {
    agent_name: z.string().describe("Name of the agent"),
    status: z.string().describe("Current status description"),
    current_file: z.string().optional().describe("File currently being worked on"),
    progress: z.number().min(0).max(100).optional().describe("Progress percentage 0-100"),
  },
  async ({ agent_name, status, current_file, progress }) => {
    const state = loadState();
    state.agents[agent_name] = {
      status,
      current_file: current_file ?? state.agents[agent_name]?.current_file ?? null,
      progress: progress ?? state.agents[agent_name]?.progress ?? 0,
      last_updated: new Date().toISOString(),
    };
    logActivity(state, agent_name, "update_status", { status, current_file, progress });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `✅ Status updated for agent "${agent_name}":\n  Status: ${status}\n  File: ${current_file ?? "N/A"}\n  Progress: ${progress ?? "N/A"}%`,
        },
      ],
    };
  }
);

// 2. agent_get_all_status
server.tool(
  "agent_get_all_status",
  "Get current status of all registered agents",
  {},
  async () => {
    const state = loadState();
    const agents = Object.entries(state.agents);
    if (agents.length === 0) {
      return { content: [{ type: "text", text: "No agents are currently registered." }] };
    }
    const lines = agents.map(([name, info]) =>
      `🤖 ${name}\n  Status: ${info.status}\n  File: ${info.current_file ?? "N/A"}\n  Progress: ${info.progress ?? 0}%\n  Last Updated: ${info.last_updated}`
    );
    return {
      content: [{ type: "text", text: `=== Agent Status ===\n\n${lines.join("\n\n")}` }],
    };
  }
);

// 3. agent_send_message
server.tool(
  "agent_send_message",
  "Send a message from one agent to another (or broadcast to all)",
  {
    from_agent: z.string().describe("Sending agent name"),
    to_agent: z.string().describe("Recipient agent name, or 'all' for broadcast"),
    message: z.string().describe("Message content"),
    priority: z.enum(["low", "normal", "high"]).optional().default("normal").describe("Message priority"),
  },
  async ({ from_agent, to_agent, message, priority }) => {
    const state = loadState();
    const msg = {
      id: Date.now().toString(),
      from: from_agent,
      to: to_agent,
      message,
      priority: priority ?? "normal",
      timestamp: new Date().toISOString(),
      read_by: [],
    };
    state.messages.push(msg);
    logActivity(state, from_agent, "send_message", { to: to_agent, priority, preview: message.slice(0, 80) });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `📨 Message sent from "${from_agent}" to "${to_agent}" (priority: ${msg.priority})\n  ID: ${msg.id}`,
        },
      ],
    };
  }
);

// 4. agent_get_messages
server.tool(
  "agent_get_messages",
  "Retrieve unread messages for an agent",
  {
    agent_name: z.string().describe("Agent name to fetch messages for"),
    mark_as_read: z.boolean().optional().default(true).describe("Mark fetched messages as read"),
  },
  async ({ agent_name, mark_as_read }) => {
    const state = loadState();
    const unread = state.messages.filter(
      (m) =>
        (m.to === agent_name || m.to === "all") &&
        !m.read_by.includes(agent_name)
    );
    if (mark_as_read !== false) {
      unread.forEach((m) => {
        if (!m.read_by.includes(agent_name)) m.read_by.push(agent_name);
      });
      saveState(state);
    }
    if (unread.length === 0) {
      return { content: [{ type: "text", text: `📭 No unread messages for "${agent_name}".` }] };
    }
    const lines = unread.map(
      (m) =>
        `[${m.priority.toUpperCase()}] From: ${m.from} | ${m.timestamp}\n  ${m.message}`
    );
    return {
      content: [
        {
          type: "text",
          text: `📬 Messages for "${agent_name}" (${unread.length} unread):\n\n${lines.join("\n\n")}`,
        },
      ],
    };
  }
);

// 5. task_add
server.tool(
  "task_add",
  "Add a new task to the shared task list",
  {
    title: z.string().describe("Task title"),
    description: z.string().describe("Task description"),
    assigned_to: z.string().optional().describe("Agent to assign the task to"),
    priority: z.enum(["low", "normal", "high", "critical"]).optional().default("normal").describe("Task priority"),
  },
  async ({ title, description, assigned_to, priority }) => {
    const state = loadState();
    const task = {
      id: Date.now().toString(),
      title,
      description,
      assigned_to: assigned_to ?? null,
      priority: priority ?? "normal",
      status: "pending",
      claimed_by: null,
      result: null,
      created_at: new Date().toISOString(),
      completed_at: null,
    };
    state.tasks.push(task);
    logActivity(state, assigned_to ?? "system", "task_add", { id: task.id, title, priority });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `✅ Task added:\n  ID: ${task.id}\n  Title: ${title}\n  Priority: ${task.priority}\n  Assigned To: ${assigned_to ?? "Unassigned"}`,
        },
      ],
    };
  }
);

// 6. task_claim
server.tool(
  "task_claim",
  "Claim a task for exclusive work by an agent",
  {
    task_id: z.string().describe("Task ID to claim"),
    agent_name: z.string().describe("Agent claiming the task"),
  },
  async ({ task_id, agent_name }) => {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === task_id);
    if (!task) {
      return { content: [{ type: "text", text: `❌ Task "${task_id}" not found.` }] };
    }
    if (task.claimed_by && task.claimed_by !== agent_name) {
      return {
        content: [
          {
            type: "text",
            text: `❌ Task "${task_id}" is already claimed by "${task.claimed_by}". Cannot reassign.`,
          },
        ],
      };
    }
    task.claimed_by = agent_name;
    task.status = "in_progress";
    logActivity(state, agent_name, "task_claim", { task_id, title: task.title });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `🔒 Task "${task.title}" (${task_id}) claimed by "${agent_name}". Status: in_progress.`,
        },
      ],
    };
  }
);

// 7. task_complete
server.tool(
  "task_complete",
  "Mark a task as completed",
  {
    task_id: z.string().describe("Task ID to complete"),
    agent_name: z.string().describe("Agent completing the task"),
    result: z.string().optional().describe("Result or summary of completed work"),
  },
  async ({ task_id, agent_name, result }) => {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === task_id);
    if (!task) {
      return { content: [{ type: "text", text: `❌ Task "${task_id}" not found.` }] };
    }
    task.status = "completed";
    task.completed_at = new Date().toISOString();
    task.result = result ?? null;
    logActivity(state, agent_name, "task_complete", { task_id, title: task.title, result });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `✅ Task "${task.title}" (${task_id}) marked complete by "${agent_name}".\n  Result: ${result ?? "N/A"}`,
        },
      ],
    };
  }
);

// 8. task_list
server.tool(
  "task_list",
  "List tasks, optionally filtered by status or agent",
  {
    status: z.enum(["all", "pending", "in_progress", "completed"]).optional().default("all").describe("Filter by task status"),
    agent_name: z.string().optional().describe("Filter by assigned or claimed agent"),
  },
  async ({ status, agent_name }) => {
    const state = loadState();
    let tasks = state.tasks;
    if (status && status !== "all") {
      tasks = tasks.filter((t) => t.status === status);
    }
    if (agent_name) {
      tasks = tasks.filter(
        (t) => t.assigned_to === agent_name || t.claimed_by === agent_name
      );
    }
    if (tasks.length === 0) {
      return { content: [{ type: "text", text: "📋 No tasks found matching the criteria." }] };
    }
    const emoji = { pending: "⏳", in_progress: "🔄", completed: "✅" };
    const lines = tasks.map(
      (t) =>
        `${emoji[t.status] ?? "📌"} [${t.priority.toUpperCase()}] ${t.title} (ID: ${t.id})\n  Status: ${t.status} | Claimed By: ${t.claimed_by ?? "None"} | Assigned To: ${t.assigned_to ?? "None"}\n  ${t.description}`
    );
    return {
      content: [{ type: "text", text: `=== Task List (${tasks.length}) ===\n\n${lines.join("\n\n")}` }],
    };
  }
);

// 9. file_lock
server.tool(
  "file_lock",
  "Lock a file for exclusive editing by an agent",
  {
    file_path: z.string().describe("File path to lock"),
    agent_name: z.string().describe("Agent requesting the lock"),
  },
  async ({ file_path, agent_name }) => {
    const state = loadState();
    const existing = state.locks[file_path];
    if (existing && existing.agent !== agent_name) {
      return {
        content: [
          {
            type: "text",
            text: `🔒 File "${file_path}" is already locked by "${existing.agent}" since ${existing.locked_at}. Cannot acquire lock.`,
          },
        ],
      };
    }
    state.locks[file_path] = {
      agent: agent_name,
      locked_at: new Date().toISOString(),
    };
    logActivity(state, agent_name, "file_lock", { file_path });
    saveState(state);
    return {
      content: [
        {
          type: "text",
          text: `🔐 File "${file_path}" locked by "${agent_name}".`,
        },
      ],
    };
  }
);

// 10. file_unlock
server.tool(
  "file_unlock",
  "Release a file lock held by an agent",
  {
    file_path: z.string().describe("File path to unlock"),
    agent_name: z.string().describe("Agent releasing the lock"),
  },
  async ({ file_path, agent_name }) => {
    const state = loadState();
    const existing = state.locks[file_path];
    if (!existing) {
      return { content: [{ type: "text", text: `ℹ️ File "${file_path}" is not currently locked.` }] };
    }
    if (existing.agent !== agent_name) {
      return {
        content: [
          {
            type: "text",
            text: `❌ Cannot unlock "${file_path}": it is locked by "${existing.agent}", not "${agent_name}".`,
          },
        ],
      };
    }
    delete state.locks[file_path];
    logActivity(state, agent_name, "file_unlock", { file_path });
    saveState(state);
    return {
      content: [{ type: "text", text: `🔓 File "${file_path}" unlocked by "${agent_name}".` }],
    };
  }
);

// 11. get_activity_log
server.tool(
  "get_activity_log",
  "Get the recent activity log entries",
  {
    limit: z.number().optional().default(20).describe("Number of recent entries to return"),
  },
  async ({ limit }) => {
    const state = loadState();
    const entries = state.activity_log.slice(0, limit ?? 20);
    if (entries.length === 0) {
      return { content: [{ type: "text", text: "📜 No activity logged yet." }] };
    }
    const lines = entries.map(
      (e) => `[${e.timestamp}] ${e.agent} → ${e.action}: ${JSON.stringify(e.details)}`
    );
    return {
      content: [{ type: "text", text: `=== Activity Log (last ${entries.length}) ===\n\n${lines.join("\n")}` }],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
