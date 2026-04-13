#!/usr/bin/env npx ts-node
/**
 * migrate-to-global.ts
 *
 * One-time migration: moves all memories from per-repo collections
 * (agent_memory_<repo>) into the single global collection (agent_memory).
 *
 * Run:  npx ts-node migrate-to-global.ts
 *
 * Safe to run multiple times — uses upsert so duplicates are harmless.
 * After verifying, you can delete the old per-repo collections manually.
 */

import { ChromaClient, IncludeEnum } from "chromadb";
import * as crypto from "crypto";

const GLOBAL_COLLECTION = "agent_memory";

async function migrate() {
  const client = new ChromaClient({ path: "http://localhost:8000" });

  // Get or create the global collection
  const globalCol = await client.getOrCreateCollection({
    name: GLOBAL_COLLECTION,
    metadata: { "hnsw:space": "cosine" },
  });

  // List all existing collections
  const allCollections = await client.listCollections();
  const repoCollections = allCollections.filter((c: any) => {
    const name = typeof c === "string" ? c : c.name;
    return name && name.startsWith("agent_memory_") && name !== GLOBAL_COLLECTION;
  });

  console.log(`Found ${repoCollections.length} per-repo collection(s) to migrate.`);

  let totalMigrated = 0;

  for (const colInfo of repoCollections) {
    const colName = typeof colInfo === "string" ? colInfo : (colInfo as any).name;
    const repoName = colName.replace("agent_memory_", "");

    console.log(`\nMigrating: ${colName} (repo: ${repoName})`);

    const col = await client.getOrCreateCollection({ name: colName });
    const data = await col.get({
      include: [IncludeEnum.Metadatas, IncludeEnum.Documents, IncludeEnum.Embeddings],
    });

    if (!data.ids.length) {
      console.log(`  → Empty, skipping.`);
      continue;
    }

    console.log(`  → ${data.ids.length} memories to migrate.`);

    for (let i = 0; i < data.ids.length; i++) {
      const meta = data.metadatas![i] as Record<string, any>;
      const key = meta?.key;
      const doc = data.documents![i];
      const embedding = data.embeddings?.[i];

      if (!key || !doc) {
        console.log(`  → Skipping entry ${i} (missing key or document)`);
        continue;
      }

      // New global ID: hash of just the key (no repo prefix)
      const newId = crypto
        .createHash("sha256")
        .update(key)
        .digest("hex")
        .slice(0, 32);

      const upsertData: any = {
        ids: [newId],
        documents: [doc],
        metadatas: [{
          ...meta,
          repo: meta.repo ?? repoName,
        }],
      };

      // Include embeddings if available (avoids re-embedding)
      if (embedding) {
        upsertData.embeddings = [embedding];
      }

      await globalCol.upsert(upsertData);
      totalMigrated++;
    }

    console.log(`  → Done.`);
  }

  const globalCount = await globalCol.count();
  console.log(`\n✅ Migration complete. ${totalMigrated} memories migrated.`);
  console.log(`   Global collection "${GLOBAL_COLLECTION}" now has ${globalCount} entries.`);
  console.log(`\n⚠️  Old per-repo collections are still intact.`);
  console.log(`   To delete them, run ChromaDB API calls or use the client.deleteCollection() method.`);
}

migrate().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
