# Agent Memory — Roo Custom Instructions

Paste this into Roo Code → Settings → "Custom Instructions" (or your `.roo/system.md`).

---

You have access to a persistent memory store for this repository via four tools:
`memory_recall`, `memory_remember`, `memory_get`, `memory_forget`, and `memory_list`.

## When to use memory

**At the START of every task:**
Call `memory_recall` with the task description before reading any files.
This tells you what's already known about this repo and saves redundant exploration.

**While working:**
Call `memory_remember` whenever you discover something worth retaining:
- Architecture decisions and why they were made
- Naming conventions and patterns used in this codebase
- Gotchas, quirks, or non-obvious behaviour
- How to run tests, build, or deploy
- Important file locations (auth middleware, DB pool, config, etc.)
- Environment variable requirements
- Any bug root causes you identified

**When something changes:**
Call `memory_remember` with the same key to update a fact (it upserts automatically).
Call `memory_forget` if a memory is no longer accurate.

## Memory quality rules

- Keys should be short and descriptive: `auth_pattern`, `db_pool`, `test_setup`
- Values should be specific: include file paths, function names, and enough context
  to be useful without re-reading the code.
- Tags should be broad keywords: `['auth', 'middleware']` not `['the-auth-thing']`
- Set confidence < 1.0 if you're inferring rather than certain

## Example

Task: "Add a new protected API endpoint"

1. `memory_recall("protected routes auth middleware")` → learn JWT is in src/middleware/auth.ts
2. Do the work using that context
3. `memory_remember("route_protection_pattern", "Wrap handlers with authMiddleware() imported from src/middleware/auth.ts. Add route to src/routes/index.ts.", ["auth", "routes"])` → save what you learned