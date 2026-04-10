/**
 * agent-memory/example.ts
 *
 * Shows how a coding agent would wire AgentMemory into its workflow.
 *
 * Run:
 *   npx ts-node example.ts
 */

import { AgentMemory, RecallResult, MemoryEntry } from "./memory.js";

async function main() {
  // ── 1. Boot ──────────────────────────────────────────────────────────────
  const mem = new AgentMemory({
    repo: "my-api",          // namespace: only memories for this repo returned
    topK: 5,                 // max results from recall()
    // persistPath: "/your/custom/path"  -- defaults to ~/.agent-memory
  });

  await mem.init(); // loads model + opens ChromaDB (once per process)

  // ── 2. Agent learns things while working on the repo ─────────────────────
  await mem.remember(
    "auth_pattern",
    "Authentication is handled by JWT tokens. The middleware is in src/middleware/auth.ts. " +
    "It reads the Authorization header and verifies with jsonwebtoken. " +
    "Public routes are whitelisted in AUTH_BYPASS_ROUTES.",
    ["auth", "jwt", "middleware"],
    0.95
  );

  await mem.remember(
    "db_connection",
    "PostgreSQL connection is managed via a singleton pool in src/db/pool.ts. " +
    "Uses pg library. Max pool size is 10. Connection string from DATABASE_URL env var.",
    ["database", "postgres", "pg"],
    1.0
  );

  await mem.remember(
    "error_handling",
    "All route handlers are wrapped with asyncHandler() from src/utils/async.ts. " +
    "Unhandled errors are caught by the global error middleware in src/middleware/error.ts " +
    "and return { error: string, code: number } JSON.",
    ["error", "middleware", "async"],
    0.9
  );

  await mem.remember(
    "test_setup",
    "Tests use Vitest. Run with `npm test`. Integration tests need a real DB — " +
    "use `docker-compose up -d test-db` first. Unit tests mock the db pool.",
    ["testing", "vitest", "docker"],
    1.0
  );

  await mem.remember(
    "env_vars",
    "Required env vars: DATABASE_URL, JWT_SECRET, PORT (default 3000), " +
    "LOG_LEVEL (debug|info|warn|error). Copy .env.example to .env to get started.",
    ["env", "config", "setup"],
    1.0
  );

  console.log(`\nTotal memories stored: ${await mem.count()}\n`);

  // ── 3. Agent recalls relevant context before starting a new task ──────────
  console.log("=== Recall: 'how do I add a protected route?' ===");
  const hits = await mem.recall("how do I add a protected route?");
  hits.forEach((h: RecallResult) => {
    console.log(`  [${h.score.toFixed(3)}] ${h.key}: ${h.value.slice(0, 80)}...`);
  });

  console.log("\n=== Recall with tag filter: 'testing' ===");
  const testHits = await mem.recall("how do I run tests?", ["testing"]);
  testHits.forEach((h: RecallResult) => {
    console.log(`  [${h.score.toFixed(3)}] ${h.key}: ${h.value.slice(0, 80)}...`);
  });

  // ── 4. Direct key lookup ──────────────────────────────────────────────────
  const entry = await mem.get("db_connection");
  console.log("\n=== Direct get: db_connection ===");
  console.log(`  key:  ${entry?.key}`);
  console.log(`  tags: ${entry?.tags.join(", ")}`);
  console.log(`  val:  ${entry?.value.slice(0, 80)}...`);

  // ── 5. Update an existing memory (upsert by key) ──────────────────────────
  await mem.remember(
    "auth_pattern",
    "Authentication uses JWT. Middleware: src/middleware/auth.ts. " +
    "Updated in v2: tokens now also accepted via __session cookie for web clients.",
    ["auth", "jwt", "middleware", "cookie"],
    1.0
  );
  console.log("\n[memory] auth_pattern updated.");

  // ── 6. List all memories ──────────────────────────────────────────────────
  const all = await mem.list();
  console.log(`\n=== All memories (${all.length}) ===`);
  all.forEach((e: MemoryEntry) => console.log(`  - ${e.key} [${e.tags.join(", ")}]`));
}

main().catch(console.error);
