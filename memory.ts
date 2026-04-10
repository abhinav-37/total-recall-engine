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
  private persistPath: string;
  private model: string;
  private topK: number;
  private collectionName: string;

  constructor(opts: AgentMemoryOptions = {}) {
    this.repo = opts.repo ?? "default";
    this.persistPath =
      opts.persistPath ?? path.join(os.homedir(), ".agent-memory");
    this.model = opts.model ?? "Xenova/all-MiniLM-L6-v2";
    this.topK = opts.topK ?? 5;
    // One ChromaDB collection per repo so memories are namespaced
    this.collectionName = `agent_memory_${this.repo.replace(/[^a-z0-9]/gi, "_")}`;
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
