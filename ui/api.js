/**
 * api.js — ChromaDB HTTP API layer (Single Responsibility)
 *
 * All network calls are isolated here. To swap the backend,
 * only this file needs to change (Open/Closed Principle).
 *
 * Uses relative /api/* paths so requests are proxied through
 * server.py on the same origin — no CORS issues.
 */

const TENANT = 'default_tenant';
const DB     = 'default_database';
const BASE   = `/api/v2/tenants/${TENANT}/databases/${DB}`;

async function chromaFetch(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function fetchCollections() {
  return chromaFetch(`${BASE}/collections`);
}

export async function fetchCollectionRecords(collectionId) {
  return chromaFetch(`${BASE}/collections/${collectionId}/get`, {
    method: 'POST',
    body: JSON.stringify({ limit: 1000, include: ['documents', 'metadatas'] }),
  });
}

// ── REST write operations (proxied to RestServer on :3457) ────────────────────

async function restFetch(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function createMemory({ repo, key, value, tags, confidence }) {
  return restFetch('/memory', {
    method: 'POST',
    body: JSON.stringify({ repo, key, value, tags, confidence }),
  });
}

export async function updateMemory(key, { repo, value, tags, confidence }) {
  return restFetch(`/memory/${encodeURIComponent(key)}?repo=${encodeURIComponent(repo)}`, {
    method: 'PUT',
    body: JSON.stringify({ repo, value, tags, confidence }),
  });
}

export async function deleteMemory(key, repo) {
  return restFetch(`/memory/${encodeURIComponent(key)}?repo=${encodeURIComponent(repo)}`, {
    method: 'DELETE',
  });
}
