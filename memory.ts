/**
 * agent-memory/memory.ts
 *
 * Vector memory store for a coding agent.
 * Uses ChromaDB (local, no server) + @xenova/transformers for embeddings.
 *
 * Install:
 *   npm install chromadb chromadb-default-embed @xenova/transformers
 *
 * Usage:
 *   import { AgentMemory } from "./memory";
 *   const mem = new AgentMemory({ repo: "my-api" });
 *   await mem.init();
 *
 *   await mem.remember("auth_pattern", "JWT verified in middleware/auth.ts", ["auth", "jwt"]);
 *   const hits = await mem.recall("how is authentication handled?");
 */

import { ChromaClient, Collection, IncludeEnum } from "chromadb";
import { pipeline, FeatureExtractionPipeline } from "@xenova/transformers";
import * as crypto from "crypto";
import * as path from "path";
import * as os from "os";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MemoryEntry {
  id: string;
  key: string;
  value: string;
  tags: string[];
  repo: string;
  confidence: number; // 0–1, how reliable this fact is
  createdAt: string;
  updatedAt: string;
}

export interface RecallResult extends MemoryEntry {
  score: number; // cosine similarity distance (lower = closer)
}

export interface AgentMemoryOptions {
  /** Repo name used to namespace memories (default: "default") */
  repo?: string;
  /** A shared/global repo whose memories are always included in list & recall (default: "vutto") */
  sharedRepo?: string;
  /** Where ChromaDB persists data (default: ~/.agent-memory) */
  persistPath?: string;
  /** Embedding model from HuggingFace (default: all-MiniLM-L6-v2) */
  model?: string;
  /** Max results returned by recall() (default: 5) */
  topK?: number;
}

// ─── AgentMemory ──────────────────────────────────────────────────────────────

export class AgentMemory {
  private client!: ChromaClient;
  private collection!: Collection;
  private embedder!: FeatureExtractionPipeline;

  private repo: string;
  private sharedRepo: string;
  private persistPath: string;
  private model: string;
  private topK: number;
  private collectionName: string;
  private sharedCollectionName: string;

  constructor(opts: AgentMemoryOptions = {}) {
    this.repo = opts.repo ?? "default";
    this.sharedRepo = opts.sharedRepo ?? "vutto";
    this.persistPath =
      opts.persistPath ?? path.join(os.homedir(), ".agent-memory");
    this.model = opts.model ?? "Xenova/all-MiniLM-L6-v2";
    this.topK = opts.topK ?? 5;
    // One ChromaDB collection per repo so memories are namespaced
    this.collectionName = `agent_memory_${this.repo.replace(/[^a-z0-9]/gi, "_")}`;
    this.sharedCollectionName = `agent_memory_${this.sharedRepo.replace(/[^a-z0-9]/gi, "_")}`;
  }

  /**
   * Must be called once before any other method.
   * Initialises the embedding model and ChromaDB collection.
   */
  async init(): Promise<void> {
    // Load embedding pipeline (downloads model on first run, cached after)
    console.log(`[memory] Loading embedding model: ${this.model}`);
    this.embedder = await pipeline("feature-extraction", this.model);

    // ChromaDB via HTTP client to running server
    this.client = new ChromaClient({
      path: "http://localhost:8000",
    });

    this.collection = await this.client.getOrCreateCollection({
      name: this.collectionName,
      metadata: { "hnsw:space": "cosine" },
    });

    const count = await this.collection.count();
    console.log(
      `[memory] Ready — collection "${this.collectionName}" (${count} entries)`
    );
  }

  // ─── Write ──────────────────────────────────────────────────────────────────

  /**
   * Store or update a memory.
   *
   * If a memory with the same `key` already exists in this repo,
   * it is replaced (upsert). This keeps the store clean.
   *
   * @param key       Short identifier, e.g. "auth_pattern"
   * @param value     The fact to remember (plain English or code snippet)
   * @param tags      Keywords for later filtering, e.g. ["auth", "jwt"]
   * @param confidence 0–1 reliability score (default 1.0)
   */
  async remember(
    key: string,
    value: string,
    tags: string[] = [],
    confidence = 1.0
  ): Promise<MemoryEntry> {
    const now = new Date().toISOString();
    const id = this.idForKey(key);

    // Check if this key already exists so we can preserve createdAt
    let createdAt = now;
    try {
      const existing = await this.collection.get({ ids: [id] });
      if (existing.ids.length > 0 && existing.metadatas?.[0]) {
        createdAt = (existing.metadatas[0].createdAt as string) ?? now;
      }
    } catch {
      // not found — fine
    }

    const entry: MemoryEntry = {
      id,
      key,
      value,
      tags,
      repo: this.repo,
      confidence,
      createdAt,
      updatedAt: now,
    };

    const embedding = await this.embed(value);

    // ChromaDB upsert: insert if new, replace if exists
    await this.collection.upsert({
      ids: [id],
      embeddings: [embedding],
      documents: [value],
      metadatas: [
        {
          key,
          tags: tags.join(","),
          repo: this.repo,
          confidence,
          createdAt,
          updatedAt: now,
        },
      ],
    });

    console.log(`[memory] Stored: "${key}"`);
    return entry;
  }

  /**
   * Forget a specific memory by key.
   */
  async forget(key: string): Promise<void> {
    await this.collection.delete({ ids: [this.idForKey(key)] });
    console.log(`[memory] Forgotten: "${key}"`);
  }

  /**
   * Forget a memory by key, searching current repo first then shared repo.
   */
  async forgetAll(key: string): Promise<void> {
    // Try current repo first
    const localId = this.idForKey(key);
    const localResult = await this.collection.get({ ids: [localId] });
    if (localResult.ids.length > 0) {
      await this.collection.delete({ ids: [localId] });
      console.log(`[memory] Forgotten: "${key}" from repo "${this.repo}"`);
      return;
    }

    // If current repo IS the shared repo, nothing more to do
    if (this.collectionName === this.sharedCollectionName) {
      console.log(`[memory] Key "${key}" not found in any collection`);
      return;
    }

    // Try shared repo
    try {
      const sharedCol = await this.client.getOrCreateCollection({
        name: this.sharedCollectionName,
      });
      const sharedId = this.idForKeyWithRepo(key, this.sharedRepo);
      await sharedCol.delete({ ids: [sharedId] });
      console.log(`[memory] Forgotten: "${key}" from shared repo "${this.sharedRepo}"`);
    } catch {
      console.log(`[memory] Key "${key}" not found in any collection`);
    }
  }

  // ─── Read ───────────────────────────────────────────────────────────────────

  /**
   * Retrieve the most relevant memories for a query using semantic search.
   *
   * @param query   Natural language question or code snippet
   * @param filter  Optional tag(s) to restrict results
   * @returns       Array of RecallResult sorted by relevance (best first)
   */
  async recall(query: string, filter?: string[]): Promise<RecallResult[]> {
    const embedding = await this.embed(query);

    const whereClause =
      filter && filter.length > 0
        ? { tags: { $in: filter.map((t) => t) } }
        : undefined;

    const results = await this.collection.query({
      queryEmbeddings: [embedding],
      nResults: this.topK,
      where: whereClause as any,
      include: [
        IncludeEnum.Metadatas,
        IncludeEnum.Documents,
        IncludeEnum.Distances,
      ],
    });

    if (!results.ids[0]) return [];

    return results.ids[0].map((id, i) => {
      const meta = results.metadatas![0][i] as Record<string, any>;
      return {
        id,
        key: meta.key,
        value: results.documents![0][i] ?? "",
        tags: meta.tags ? meta.tags.split(",") : [],
        repo: meta.repo,
        confidence: meta.confidence ?? 1,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        score: results.distances![0][i],
      } satisfies RecallResult;
    });
  }

  /**
   * Retrieve the most relevant memories from current repo + shared repo using semantic search.
   * Merges results from both collections and returns the top K sorted by relevance.
   */
  async recallAll(query: string, filter?: string[]): Promise<RecallResult[]> {
    const embedding = await this.embed(query);

    // Deduplicate: if current repo IS the shared repo, only query once
    const targetNames = new Set([this.collectionName, this.sharedCollectionName]);
    let allHits: RecallResult[] = [];

    for (const name of targetNames) {
      try {
        const col = await this.client.getOrCreateCollection({ name });

        const whereClause =
          filter && filter.length > 0
            ? { tags: { $in: filter.map((t) => t) } }
            : undefined;

        const results = await col.query({
          queryEmbeddings: [embedding],
          nResults: this.topK,
          where: whereClause as any,
          include: [
            IncludeEnum.Metadatas,
            IncludeEnum.Documents,
            IncludeEnum.Distances,
          ],
        });

        if (!results.ids[0]) continue;

        const hits = results.ids[0].map((id, i) => {
          const meta = results.metadatas![0][i] as Record<string, any>;
          return {
            id,
            key: meta.key,
            value: results.documents![0][i] ?? "",
            tags: meta.tags ? meta.tags.split(",") : [],
            repo: meta.repo ?? name.replace("agent_memory_", ""),
            confidence: meta.confidence ?? 1,
            createdAt: meta.createdAt,
            updatedAt: meta.updatedAt,
            score: results.distances![0][i],
          } satisfies RecallResult;
        });

        allHits = allHits.concat(hits);
      } catch {
        // skip if collection doesn't exist
      }
    }

    // Sort by distance (lower = more relevant) and return top K
    allHits.sort((a, b) => a.score - b.score);
    return allHits.slice(0, this.topK);
  }

  /**
   * Fetch a single memory by exact key. Returns null if not found.
   */
  async get(key: string): Promise<MemoryEntry | null> {
    const result = await this.collection.get({
      ids: [this.idForKey(key)],
      include: [IncludeEnum.Metadatas, IncludeEnum.Documents],
    });

    if (!result.ids.length) return null;

    const meta = result.metadatas![0] as Record<string, any>;
    return {
      id: result.ids[0],
      key: meta.key,
      value: result.documents![0] ?? "",
      tags: meta.tags ? meta.tags.split(",") : [],
      repo: meta.repo,
      confidence: meta.confidence ?? 1,
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
    };
  }

  /**
   * Fetch a single memory by exact key, searching current repo first then shared repo.
   * Returns null if not found in either collection.
   */
  async getAll(key: string): Promise<MemoryEntry | null> {
    // Try current repo first
    const local = await this.get(key);
    if (local) return local;

    // If current repo IS the shared repo, no need to search again
    if (this.collectionName === this.sharedCollectionName) return null;

    // Try shared repo
    try {
      const sharedCol = await this.client.getOrCreateCollection({
        name: this.sharedCollectionName,
      });
      const sharedId = this.idForKeyWithRepo(key, this.sharedRepo);
      const result = await sharedCol.get({
        ids: [sharedId],
        include: [IncludeEnum.Metadatas, IncludeEnum.Documents],
      });

      if (!result.ids.length) return null;

      const meta = result.metadatas![0] as Record<string, any>;
      return {
        id: result.ids[0],
        key: meta.key,
        value: result.documents![0] ?? "",
        tags: meta.tags ? meta.tags.split(",") : [],
        repo: meta.repo ?? this.sharedRepo,
        confidence: meta.confidence ?? 1,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
      };
    } catch {
      return null;
    }
  }

  /**
   * List all memories in this repo, optionally filtered by tag.
   */
  async list(tag?: string): Promise<MemoryEntry[]> {
    const where = tag ? { tags: { $contains: tag } as any } : undefined;
    const result = await this.collection.get({
      where,
      include: [IncludeEnum.Metadatas, IncludeEnum.Documents],
    });

    return result.ids.map((id, i) => {
      const meta = result.metadatas![i] as Record<string, any>;
      return {
        id,
        key: meta.key,
        value: result.documents![i] ?? "",
        tags: meta.tags ? meta.tags.split(",") : [],
        repo: meta.repo,
        confidence: meta.confidence ?? 1,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
      };
    });
  }

  /**
   * List memories from current repo + shared repo, optionally filtered by tag.
   * Deduplicates if current repo IS the shared repo.
   */
  async listAll(tag?: string): Promise<MemoryEntry[]> {
    const targetNames = new Set([this.collectionName, this.sharedCollectionName]);
    const allEntries: MemoryEntry[] = [];

    for (const name of targetNames) {
      try {
        const col = await this.client.getOrCreateCollection({ name });
        const where = tag ? { tags: { $contains: tag } as any } : undefined;
        const result = await col.get({
          where,
          include: [IncludeEnum.Metadatas, IncludeEnum.Documents],
        });

        for (let i = 0; i < result.ids.length; i++) {
          const meta = result.metadatas![i] as Record<string, any>;
          allEntries.push({
            id: result.ids[i],
            key: meta.key,
            value: result.documents![i] ?? "",
            tags: meta.tags ? meta.tags.split(",") : [],
            repo: meta.repo ?? name.replace("agent_memory_", ""),
            confidence: meta.confidence ?? 1,
            createdAt: meta.createdAt,
            updatedAt: meta.updatedAt,
          });
        }
      } catch {
        // skip if collection doesn't exist
      }
    }

    return allEntries;
  }

  /**
   * Total number of memories stored in this repo.
   */
  async count(): Promise<number> {
    return this.collection.count();
  }

  /**
   * Delete ALL memories in this repo. Irreversible.
   */
  async clear(): Promise<void> {
    await this.client.deleteCollection({ name: this.collectionName });
    this.collection = await this.client.getOrCreateCollection({
      name: this.collectionName,
      metadata: { "hnsw:space": "cosine" },
    });
    console.log(`[memory] Cleared all memories for repo "${this.repo}"`);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  /**
   * Build a stable, deterministic ID for a given key in this repo.
   * Same key + repo always maps to the same ChromaDB document ID,
   * enabling safe upserts.
   */
  private idForKey(key: string): string {
    return crypto
      .createHash("sha256")
      .update(`${this.repo}:${key}`)
      .digest("hex")
      .slice(0, 32);
  }

  /**
   * Build a stable, deterministic ID for a given key in a specific repo.
   * Used when looking up keys in the shared repo collection.
   */
  private idForKeyWithRepo(key: string, repo: string): string {
    return crypto
      .createHash("sha256")
      .update(`${repo}:${key}`)
      .digest("hex")
      .slice(0, 32);
  }

  /**
   * Embed a string using the local sentence-transformers model.
   * Returns a flat float array (mean-pooled over tokens).
   */
  private async embed(text: string): Promise<number[]> {
    const output = await this.embedder(text, {
      pooling: "mean",
      normalize: true,
    });
    return Array.from(output.data as Float32Array);
  }
}
