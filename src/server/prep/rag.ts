import "server-only";
import { createHash } from "node:crypto";
import { EMBEDDING_DIM, embedQuery, embedTexts, embeddingModelName } from "@/lib/ai";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

/**
 * Retrieval for the interview AI: admin-written knowledge plus, with the
 * student's consent, their own CV.
 *
 * Similarity search runs inside Postgres against a pgvector HNSW index. The
 * alternative — reading every chunk out and scoring it in Node — costs one full
 * table scan per question asked, which on a metered database is the single
 * most expensive thing the app could do.
 *
 * Isolation: a query only ever sees documents with no owner (shared knowledge)
 * or documents owned by the asking student. That rule lives in one WHERE clause
 * below and must not be loosened — a student's CV is the most sensitive thing
 * we hold.
 */

/** Characters per chunk. Large enough to hold a whole bullet or short paragraph. */
/**
 * How similar a chunk must be before it is worth spending prompt tokens on.
 *
 * Measured against `gemini-embedding-001` on 27 December 2026: genuinely
 * relevant questions scored 0.623–0.750, while questions about lasagne, cricket
 * and car tyres scored 0.423–0.483. Anything in between separates the two, so
 * this sits mid-band with headroom either side.
 *
 * The old 0.22 was calibrated for the offline hash fallback, whose scores are
 * far smaller — against real embeddings it admitted everything, which cost
 * tokens on every call and fed unrelated background into the questions.
 *
 * Worth re-measuring as the knowledge base grows beyond interview technique.
 */
export const MIN_RELEVANCE = 0.55;

const CHUNK_SIZE = 900;
/** Overlap, so a sentence split across a boundary still matches from either side. */
const CHUNK_OVERLAP = 120;

export type RagDocumentType = "knowledge" | "resume" | "project" | "skill";

export function cleanText(text: string): string {
  return (text ?? "")
    .replace(/\u0000/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function contentHash(text: string): string {
  return createHash("sha256").update(cleanText(text), "utf8").digest("hex");
}

/** Splits text on the nearest sentence or line break before the size limit. */
export function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  if (cleaned.length <= size) return [cleaned];

  const chunks: string[] = [];
  let start = 0;

  while (start < cleaned.length) {
    let end = Math.min(start + size, cleaned.length);
    if (end < cleaned.length) {
      const half = start + Math.floor(size / 2);
      const boundary = Math.max(
        cleaned.lastIndexOf("\n", end),
        cleaned.lastIndexOf(". ", end),
        cleaned.lastIndexOf(" ", end),
      );
      // Only honour a boundary that is not absurdly early, or chunks get tiny.
      if (boundary > half) end = boundary + 1;
    }
    const chunk = cleaned.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

/** Postgres vector literal. Rejected rather than truncated on a width mismatch. */
function vectorLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIM) {
    throw new Error(`Expected a ${EMBEDDING_DIM}-dimension embedding, got ${values.length}`);
  }
  return `[${values.map((v) => (Number.isFinite(v) ? v.toFixed(7) : "0")).join(",")}]`;
}

export type IndexDocumentInput = {
  title: string;
  content: string;
  documentType: RagDocumentType;
  /** Stable reference to what this came from, e.g. `knowledge:<id>`. */
  sourceRef: string;
  /** Null for shared knowledge; set for anything derived from one student. */
  userId?: string | null;
  resumeId?: string | null;
  company?: string | null;
  role?: string | null;
  topic?: string | null;
  /** Re-embed even when the text has not changed (e.g. after a model switch). */
  force?: boolean;
};

/**
 * Indexes or re-indexes one document. Unchanged content is skipped, so calling
 * this on every save is cheap. Failure is recorded on the row rather than
 * thrown: a CV that will not embed should not fail the upload.
 *
 * `reindexed` says whether embeddings were actually spent on this call.
 */
export async function indexDocument(input: IndexDocumentInput) {
  const cleaned = cleanText(input.content);
  const hash = contentHash(cleaned);
  const userId = input.userId ?? null;

  const existing = await db.ragDocument.findFirst({
    where: { documentType: input.documentType, sourceRef: input.sourceRef, userId },
  });

  // Unchanged text is only genuinely unchanged if the vectors still came from
  // the model we query with. After a model switch `retrieve` stops looking at
  // the old ones, so skipping them here would strand the document: indexed,
  // untouched by a plain reindex, and invisible for good.
  const sameModel = existing?.embeddingModel === embeddingModelName();

  if (existing && !input.force && sameModel && existing.contentHash === hash && existing.status === "INDEXED") {
    return { ...existing, reindexed: false };
  }

  const fields = {
    title: input.title.slice(0, 300),
    documentType: input.documentType,
    sourceRef: input.sourceRef,
    userId,
    resumeId: input.resumeId ?? null,
    company: input.company ?? null,
    role: input.role ?? null,
    topic: input.topic?.slice(0, 120) ?? null,
    contentHash: hash,
    embeddingModel: "pending",
    status: "PENDING" as const,
    errorMessage: null,
  };

  const doc = existing
    ? await db.ragDocument.update({ where: { id: existing.id }, data: fields })
    : await db.ragDocument.create({ data: fields });

  try {
    await db.ragChunk.deleteMany({ where: { documentId: doc.id } });

    const chunks = chunkText(cleaned);
    if (chunks.length === 0) {
      const empty = await db.ragDocument.update({
        where: { id: doc.id },
        data: { chunkCount: 0, status: "INDEXED", embeddingModel: "none", indexedAt: new Date() },
      });
      return { ...empty, reindexed: true };
    }

    const { vectors, model } = await embedTexts(chunks);

    // One statement, so a chunk and its vector are never written separately.
    const rows = chunks.map((text, i) =>
      Prisma.sql`(
        ${createId()},
        ${doc.id},
        ${i},
        ${text},
        ${JSON.stringify({ documentType: input.documentType, topic: input.topic ?? "", company: input.company ?? "", role: input.role ?? "" })}::jsonb,
        ${vectorLiteral(vectors[i] ?? [])}::vector
      )`,
    );
    await db.$executeRaw`
      INSERT INTO "RagChunk" ("id", "documentId", "chunkIndex", "text", "metadata", "embedding")
      VALUES ${Prisma.join(rows)}
    `;

    const done = await db.ragDocument.update({
      where: { id: doc.id },
      data: { chunkCount: chunks.length, status: "INDEXED", embeddingModel: model, indexedAt: new Date() },
    });
    return { ...done, reindexed: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[rag] indexing failed for ${doc.id}:`, message);
    const failed = await db.ragDocument.update({
      where: { id: doc.id },
      data: { status: "FAILED", errorMessage: message.slice(0, 500) },
    });
    return { ...failed, reindexed: false };
  }
}

/** cuid-shaped id, so rows inserted by raw SQL match the ones Prisma creates. */
function createId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Removes everything derived from one uploaded CV. Called when it is deleted. */
export async function forgetResume(resumeId: string) {
  await db.ragDocument.deleteMany({ where: { resumeId } });
}

/** Removes every document derived from one student. Called on account closure. */
export async function forgetStudent(userId: string) {
  await db.ragDocument.deleteMany({ where: { userId } });
}

export type RetrievedChunk = {
  chunkId: string;
  text: string;
  score: number;
  documentType: string;
  topic: string | null;
};

/** Share of a query's words that appear in a chunk. Blended with cosine below. */
function keywordOverlap(query: string, text: string): number {
  const wanted = new Set(query.toLowerCase().match(/[a-z0-9_+#.-]{2,}/g) ?? []);
  if (wanted.size === 0) return 0;
  const found = new Set(text.toLowerCase().match(/[a-z0-9_+#.-]{2,}/g) ?? []);
  let hits = 0;
  for (const word of wanted) if (found.has(word)) hits++;
  return hits / wanted.size;
}

export type RetrieveInput = {
  query: string;
  /** Whose private documents may be read. Null reads shared knowledge only. */
  userId?: string | null;
  sessionId?: string | null;
  /** Narrow the student's side to one CV. */
  resumeId?: string | null;
  documentTypes?: RagDocumentType[];
  topK?: number;
  minScore?: number;
};

/**
 * Returns the chunks most relevant to a query, best first. Never throws: with
 * no key, no index or a database hiccup the caller gets an empty list and asks
 * a question from the curated bank instead.
 */
export async function retrieve(input: RetrieveInput): Promise<RetrievedChunk[]> {
  const started = Date.now();
  const query = input.query.trim();
  const topK = input.topK ?? 5;
  const minScore = input.minScore ?? MIN_RELEVANCE;
  const userId = input.userId ?? null;
  if (!query) return [];

  // Over-fetch, then re-rank with the keyword signal the index cannot see.
  const poolSize = Math.max(topK * 5, 25);

  try {
    const vector = vectorLiteral(await embedQuery(query));
    const types = input.documentTypes?.length ? input.documentTypes : null;
    // Vectors from two different embedding models share a shape but not a
    // meaning, so a cosine distance between them is noise wearing a plausible
    // score. Search only what the current model produced; anything indexed by
    // an older one is invisible until `npm run prep:reindex` rebuilds it.
    const embeddingModel = embeddingModelName();

    const rows = await db.$queryRaw<
      { id: string; text: string; documentType: string; topic: string | null; similarity: number }[]
    >`
      SELECT c."id", c."text", d."documentType", d."topic",
             1 - (c."embedding" <=> ${vector}::vector) AS similarity
      FROM "RagChunk" c
      JOIN "RagDocument" d ON d."id" = c."documentId"
      WHERE c."embedding" IS NOT NULL
        AND d."status" = 'INDEXED'::"RagStatus"
        AND d."embeddingModel" = ${embeddingModel}
        -- Shared knowledge, or this student's own documents. Nothing else, ever.
        AND (d."userId" IS NULL ${userId ? Prisma.sql`OR d."userId" = ${userId}` : Prisma.empty})
        ${input.resumeId ? Prisma.sql`AND (d."resumeId" IS NULL OR d."resumeId" = ${input.resumeId})` : Prisma.empty}
        ${types ? Prisma.sql`AND d."documentType" IN (${Prisma.join(types)})` : Prisma.empty}
      ORDER BY c."embedding" <=> ${vector}::vector
      LIMIT ${poolSize}
    `;

    const ranked = rows
      .map((row) => ({
        chunkId: row.id,
        text: row.text,
        documentType: row.documentType,
        topic: row.topic,
        // Cosine carries the meaning; the keyword share rescues exact matches on
        // rare tokens (a framework name, a company) that embeddings flatten.
        score: Number((0.82 * Number(row.similarity) + 0.18 * keywordOverlap(query, row.text)).toFixed(4)),
      }))
      .filter((row) => row.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    // An empty pool is normal for a thin knowledge base, but it is also exactly
    // what a model switch looks like — so when nothing matched, say which of the
    // two it was rather than leaving a silent blank.
    if (rows.length === 0) await warnIfIndexedUnderAnotherModel(embeddingModel);

    await logRetrieval(input, query, ranked, Date.now() - started, null);
    return ranked;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[rag] retrieval failed:", message);
    await logRetrieval(input, query, [], Date.now() - started, message);
    return [];
  }
}

async function logRetrieval(
  input: RetrieveInput,
  query: string,
  results: RetrievedChunk[],
  latencyMs: number,
  errorMessage: string | null,
) {
  try {
    await db.ragRetrievalLog.create({
      data: {
        userId: input.userId ?? null,
        sessionId: input.sessionId ?? null,
        queryText: query.slice(0, 1000),
        filtersUsed: {
          resumeId: input.resumeId ?? null,
          documentTypes: input.documentTypes ?? [],
          minScore: input.minScore ?? MIN_RELEVANCE,
        },
        retrievedCount: results.length,
        topScore: results[0]?.score ?? 0,
        chunkIds: results.map((r) => r.chunkId),
        latencyMs,
        errorMessage: errorMessage?.slice(0, 500) ?? null,
      },
    });
  } catch {
    // Monitoring must never break a live interview.
  }
}

/** Formats retrieved chunks for a prompt. Untrusted — wrap before sending. */
export function formatContext(chunks: RetrievedChunk[]): string {
  return chunks.map((c, i) => `[${i + 1}] ${c.text}`).join("\n\n");
}

/**
 * Logs the one explanation an empty result cannot give for itself: that the
 * chunks exist but were embedded by a model we are no longer querying with.
 */
async function warnIfIndexedUnderAnotherModel(current: string) {
  try {
    const stale = await db.ragDocument.findMany({
      where: { status: "INDEXED", embeddingModel: { not: current } },
      select: { embeddingModel: true },
      distinct: ["embeddingModel"],
      take: 5,
    });
    if (stale.length === 0) return;
    const names = stale.map((d) => d.embeddingModel).join(", ");
    console.warn(
      `[rag] nothing matched, and the knowledge base is indexed under ${names} ` +
        `while queries use ${current}. Run \`npm run prep:reindex\` to rebuild it.`,
    );
  } catch {
    // Diagnostics must never turn a thin result into a failed one.
  }
}
