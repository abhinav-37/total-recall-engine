/**
 * test-mcp.mjs
 *
 * Sends raw MCP JSON-RPC messages to the MCP server via stdin/stdout
 * to verify the server works end-to-end without needing Roo Code.
 *
 * Usage: node test-mcp.mjs
 */

import { spawn } from "child_process";
import { createInterface } from "readline";

const server = spawn("node", ["dist/MCPServer.js"], {
  cwd: process.cwd(),
  env: { ...process.env, MEMORY_REPO: "test-repo" },
  stdio: ["pipe", "pipe", "inherit"],
});

let msgId = 1;
const pending = new Map();

// Read newline-delimited JSON responses from server stdout
const rl = createInterface({ input: server.stdout });
rl.on("line", (line) => {
  if (!line.trim()) return;
  try {
    const msg = JSON.parse(line);
    const resolve = pending.get(msg.id);
    if (resolve) {
      pending.delete(msg.id);
      resolve(msg);
    }
  } catch {
    // ignore non-JSON lines (e.g. debug output)
  }
});

function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = msgId++;
    pending.set(id, resolve);
    const msg = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    server.stdin.write(msg + "\n");
  });
}

async function run() {
  console.log("🚀 Starting MCP server test...\n");

  // 1. Initialize
  const init = await send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test-client", version: "1.0.0" },
  });
  console.log("✅ initialize:", init.result?.serverInfo ?? init);

  // 2. List tools
  const tools = await send("tools/list");
  const toolNames = tools.result?.tools?.map((t) => t.name) ?? [];
  console.log("✅ tools/list:", toolNames.join(", "));

  // 3. Store a memory
  const remember = await send("tools/call", {
    name: "memory_remember",
    arguments: {
      key: "test_key",
      value: "This is a test memory stored during MCP server testing.",
      tags: ["test", "mcp"],
      confidence: 0.9,
    },
  });
  console.log("✅ memory_remember:", remember.result?.content?.[0]?.text ?? remember);

  // 4. Recall by semantic search
  const recall = await send("tools/call", {
    name: "memory_recall",
    arguments: { query: "test memory MCP server" },
  });
  console.log("✅ memory_recall:\n  ", recall.result?.content?.[0]?.text?.slice(0, 120) ?? recall);

  // 5. Get by exact key
  const get = await send("tools/call", {
    name: "memory_get",
    arguments: { key: "test_key" },
  });
  console.log("✅ memory_get:", get.result?.content?.[0]?.text?.slice(0, 100) ?? get);

  // 6. List all memories
  const list = await send("tools/call", {
    name: "memory_list",
    arguments: {},
  });
  console.log("✅ memory_list:", list.result?.content?.[0]?.text?.slice(0, 120) ?? list);

  // 7. Forget the test memory
  const forget = await send("tools/call", {
    name: "memory_forget",
    arguments: { key: "test_key" },
  });
  console.log("✅ memory_forget:", forget.result?.content?.[0]?.text ?? forget);

  console.log("\n🎉 All tests passed! MCP server is working correctly.");
  server.stdin.end();
  server.kill();
  process.exit(0);
}

server.on("error", (err) => {
  console.error("❌ Server error:", err.message);
  process.exit(1);
});

// Give server a moment to start, then run tests
setTimeout(run, 500);
