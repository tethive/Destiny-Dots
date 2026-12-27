/**
 * Rebuilds the retrieval index for the interview prep knowledge base:
 *
 *   npm run prep:reindex           only what has changed
 *   npm run prep:reindex -- --all  everything, e.g. after switching embedding model
 *
 * Student CVs are not touched: those are indexed when the student uploads one,
 * and only if they consented to AI review.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { EMBEDDING_DIM, embeddingModelName } from "@/lib/ai";
import { indexDocument } from "@/server/prep/rag";

const force = process.argv.includes("--all");

async function main() {
  const model = embeddingModelName();
  console.log(`Embedding with ${model} (${EMBEDDING_DIM} dims)${force ? ", rebuilding everything" : ""}`);
  if (model.startsWith("local-hash")) {
    console.warn("No GEMINI_API_KEY set — indexing with the offline fallback, which matches words rather than meaning.");
  }

  const docs = await db.interviewKnowledge.findMany({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  if (docs.length === 0) {
    console.log("Nothing to index. Run `npm run db:seed:prep` first.");
    return;
  }

  let indexed = 0;
  let skipped = 0;
  let failed = 0;

  for (const doc of docs) {
    const result = await indexDocument({
      title: doc.title,
      content: doc.content,
      documentType: "knowledge",
      sourceRef: `knowledge:${doc.id}`,
      company: doc.company,
      role: doc.role,
      topic: doc.topic,
      force,
    });

    if (result.status === "FAILED") {
      failed++;
      console.error(`  failed     ${doc.title} — ${result.errorMessage}`);
    } else if (result.reindexed) {
      indexed++;
      console.log(`  indexed    ${doc.title} — ${result.chunkCount} chunks`);
    } else {
      skipped++;
      console.log(`  unchanged  ${doc.title}`);
    }
  }

  // Drop index entries whose knowledge document has been deleted or retired.
  const live = new Set(docs.map((d) => `knowledge:${d.id}`));
  const stale = await db.ragDocument.findMany({
    where: { documentType: "knowledge", userId: null },
    select: { id: true, sourceRef: true, title: true },
  });
  const orphans = stale.filter((d) => !live.has(d.sourceRef));
  if (orphans.length) {
    await db.ragDocument.deleteMany({ where: { id: { in: orphans.map((o) => o.id) } } });
    console.log(`  removed  ${orphans.length} document(s) no longer in the knowledge base`);
  }

  const totals = await db.ragChunk.count();
  console.log(`\n${indexed} indexed, ${skipped} unchanged, ${failed} failed. ${totals} chunks searchable.`);
  process.exitCode = failed > 0 ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
