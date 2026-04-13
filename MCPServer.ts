#!/usr/bin/env node
/**
 * agent-memory/mcp-server.ts
 *
 * MCP server that exposes AgentMemory as tools Roo Code can call.
 *
 * Install MCP SDK:
 *   npm install @modelcontextprotocol/sdk
 *
 * Then register this in Roo's MCP settings (see README).
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { AgentMemory } from "./memory.js";

// ── Boot memory (repo = current working directory name) ───────────────────────
const repo = process.env.MEMORY_REPO ?? process.cwd().split("/").at(-1) ?? "default";
const sharedRepo = process.env.MEMORY_SHARED_REPO ?? "vutto";
const mem = new AgentMemory({ repo, sharedRepo });

let ready = false;
const initPromise = mem.init().then(() => { ready = true; });

// ── MCP Server ────────────────────────────────────────────────────────────────
const server = new Server(
  { name: "agent-memory", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ── Tool definitions (what Roo sees) ─────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "memory_remember",
      description:
        "Store an important fact, decision, or pattern discovered while working on this repo. " +
        "Call this whenever you learn something worth remembering: architecture decisions, " +
        "naming conventions, gotchas, env setup, API patterns, test quirks, etc.",
      inputSchema: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "Short unique identifier, e.g. 'auth_pattern' or 'db_connection'",
          },
          value: {
            type: "string",
            description: "The full fact to remember. Be specific — include file paths, function names, and context.",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Keywords for filtering later, e.g. ['auth', 'jwt', 'middleware']",
          },
          confidence: {
            type: "number",
            description: "How confident you are this is correct (0.0–1.0). Default 1.0.",
          },
        },
        required: ["key", "value"],
      },
    },
    {
      name: "memory_recall",
      description:
        "Search memory for facts relevant to what you're working on. " +
        "Call this at the START of any task, before reading files, to check what's already known. " +
        "Use natural language — semantic search will find related memories even if wording differs.",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Natural language question or description of what you need, e.g. 'how is auth handled?'",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Optional: restrict results to memories with these tags",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "memory_get",
      description: "Fetch a specific memory by its exact key.",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "Exact key of the memory to fetch" },
        },
        required: ["key"],
      },
    },
    {
      name: "memory_forget",
      description: "Delete a memory that is outdated or incorrect.",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "Exact key of the memory to delete" },
        },
        required: ["key"],
      },
    },
    {
      name: "memory_list",
      description: "List all stored memories across all repos, optionally filtered by tag.",
      inputSchema: {
        type: "object",
        properties: {
          tag: { type: "string", description: "Optional tag to filter by" },
        },
      },
    },
  ],
}));

// ── Tool handlers ─────────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  await initPromise; // ensure memory is ready before any call

  const { name, arguments: args } = request.params;

  if (!args) throw new Error("Missing arguments");

  try {
    switch (name) {
      case "memory_remember": {
        const entry = await mem.remember(
          args.key as string,
          args.value as string,
          (args.tags as string[]) ?? [],
          (args.confidence as number) ?? 1.0
        );
        return {
          content: [
            {
              type: "text",
              text: `Stored memory "${entry.key}" (id: ${entry.id})`,
            },
          ],
        };
      }

      case "memory_recall": {
        const hits = await mem.recallAll(
          args.query as string,
          args.tags as string[] | undefined
        );
        if (hits.length === 0) {
          return {
            content: [{ type: "text", text: "No relevant memories found." }],
          };
        }
        const formatted = hits
          .map(
            (h, i) =>
              `${i + 1}. [${h.score.toFixed(3)}] **${h.key}** (repo: ${h.repo}, tags: ${h.tags.join(", ")})\n   ${h.value}`
          )
          .join("\n\n");
        return { content: [{ type: "text", text: formatted }] };
      }

      case "memory_get": {
        const entry = await mem.getAll(args.key as string);
        if (!entry) {
          return {
            content: [{ type: "text", text: `No memory found for key "${args.key}"` }],
          };
        }
        return {
          content: [
            {
              type: "text",
              text: `**${entry.key}** (tags: ${entry.tags.join(", ")}, confidence: ${entry.confidence})\n${entry.value}`,
            },
          ],
        };
      }

      case "memory_forget": {
        await mem.forgetAll(args.key as string);
        return {
          content: [{ type: "text", text: `Forgotten: "${args.key}"` }],
        };
      }

      case "memory_list": {
        const entries = await mem.listAll(args.tag as string | undefined);
        if (entries.length === 0) {
          return { content: [{ type: "text", text: "No memories stored yet." }] };
        }
        const lines = entries.map(
          (e) => `- **${e.key}** [${e.tags.join(", ")}] (repo: ${e.repo}): ${e.value.slice(0, 80)}...`
        );
        return {
          content: [
            {
              type: "text",
              text: `${entries.length} memories:\n\n${lines.join("\n")}`,
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error: ${(err as Error).message}` }],
      isError: true,
    };
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);