#!/usr/bin/env node
/**
 * RestServer.ts — HTTP REST API for AgentMemory (Single Responsibility)
 *
 * Exposes CRUD operations over HTTP so the UI can create, update, and delete
 * memories without needing to generate embeddings client-side.
 *
 * Endpoints:
 *   GET    /memory?repo=<repo>           — list all memories for a repo
 *   POST   /memory                       — create/upsert a memory
 *   PUT    /memory/:key?repo=<repo>      — update a memory by key
 *   DELETE /memory/:key?repo=<repo>      — delete a memory by key
 *
 * Start:
 *   node dist/RestServer.js              (default port 3457)
 *   PORT=4000 node dist/RestServer.js
 */

import * as http from "http";
import { AgentMemory } from "./memory.js";

const PORT = parseInt(process.env.REST_PORT ?? "3457", 10);

// ── Memory pool: one AgentMemory instance per repo ────────────────────────────

const pool = new Map<string, AgentMemory>();

async function getMemory(repo: string): Promise<AgentMemory> {
  if (!pool.has(repo)) {
    const mem = new AgentMemory({ repo });
    await mem.init();
    pool.set(repo, mem);
  }
  return pool.get(repo)!;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(payload);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => { data += chunk; });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function parseUrl(req: http.IncomingMessage): { pathname: string; params: URLSearchParams } {
  const base = `http://localhost${req.url ?? "/"}`;
  const url = new URL(base);
  return { pathname: url.pathname, params: url.searchParams };
}

// ── Route handlers ────────────────────────────────────────────────────────────

async function handleList(
  res: http.ServerResponse,
  params: URLSearchParams
): Promise<void> {
  const repo = params.get("repo") ?? "default";
  const tag  = params.get("tag") ?? undefined;
  const mem  = await getMemory(repo);
  const entries = await mem.list(tag);
  sendJson(res, 200, entries);
}

async function handleCreate(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const raw = await readBody(req);
  const { repo = "default", key, value, tags = [], confidence = 1.0 } = JSON.parse(raw);
  if (!key || !value) {
    sendJson(res, 400, { error: "key and value are required" });
    return;
  }
  const mem   = await getMemory(repo);
  const entry = await mem.remember(key, value, tags, confidence);
  sendJson(res, 201, entry);
}

async function handleUpdate(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  key: string,
  params: URLSearchParams
): Promise<void> {
  const raw = await readBody(req);
  const { repo = params.get("repo") ?? "default", value, tags, confidence } = JSON.parse(raw);
  if (!value) {
    sendJson(res, 400, { error: "value is required" });
    return;
  }
  const mem      = await getMemory(repo);
  const existing = await mem.get(key);
  const entry    = await mem.remember(
    key,
    value,
    tags ?? existing?.tags ?? [],
    confidence ?? existing?.confidence ?? 1.0
  );
  sendJson(res, 200, entry);
}

async function handleDelete(
  res: http.ServerResponse,
  key: string,
  params: URLSearchParams
): Promise<void> {
  const repo = params.get("repo") ?? "default";
  const mem  = await getMemory(repo);
  await mem.forget(key);
  sendJson(res, 200, { deleted: key });
}

// ── Router ────────────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  const { pathname, params } = parseUrl(req);
  const method = req.method?.toUpperCase() ?? "GET";

  // CORS preflight
  if (method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }

  try {
    // /memory  or  /memory/:key
    const match = pathname.match(/^\/memory(?:\/(.+))?$/);
    if (!match) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const key = match[1] ? decodeURIComponent(match[1]) : null;

    if (method === "GET"    && !key) return handleList(res, params);
    if (method === "POST"   && !key) return handleCreate(req, res);
    if (method === "PUT"    &&  key) return handleUpdate(req, res, key, params);
    if (method === "DELETE" &&  key) return handleDelete(res, key, params);

    sendJson(res, 405, { error: "Method not allowed" });

  } catch (err) {
    console.error("[rest]", err);
    sendJson(res, 500, { error: (err as Error).message });
  }
});

server.listen(PORT, () => {
  console.log(`[rest] AgentMemory REST API → http://localhost:${PORT}`);
});
