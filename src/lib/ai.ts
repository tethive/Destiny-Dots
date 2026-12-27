import "server-only";
import { env, features } from "@/lib/env";
import { trackUsage } from "@/server/usage";

/**
 * Small wrapper around the Gemini REST API, used by the interview simulator.
 *
 * Everything here fails soft: without a key, or when Google is slow, busy or
 * over quota, the caller gets null and falls back to the curated question bank
 * and rule-based scoring, so an interview never breaks mid-session.
 */

const API = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT_MS = 30_000;

/**
 * Tried in order. Google retires models for new keys and returns 503 when one
 * is busy, so the first that answers wins and is remembered for a short while.
 *
 * Lite leads deliberately. It is the cheapest of the three, it reports
 * `thoughtsTokenCount: 0` so nothing is billed as hidden output, and on 27
 * December 2026 it was the only one of the three answering at all — both
 * `gemini-3.8-flash` and `gemini-flash-latest` returned 503 "high demand", the
 * former taking 41 seconds to say so.
 *
 * The stronger models stay in the list rather than being removed: Lite leads,
 * but if Lite is busy a round still gets marked. Setting GEMINI_MODEL would
 * instead pin exactly one model and remove that fallback entirely.
 */
const MODEL_CANDIDATES = ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-3.8-flash"];
const MODEL_CACHE_MS = 10 * 60 * 1000;

export const aiEnabled = features.ai;

let cachedModel: { name: string; until: number } | null = null;

type AskOptions = {
  /** Instructions that describe the role, kept out of the user turn. */
  system: string;
  /** Gemini responseSchema — forces valid JSON back. */
  schema: Record<string, unknown>;
  temperature?: number;
  maxOutputTokens?: number;
};

function candidates() {
  const preferred = env.GEMINI_MODEL ? [env.GEMINI_MODEL] : MODEL_CANDIDATES;
  const cached = cachedModel && cachedModel.until > Date.now() ? cachedModel.name : null;
  return cached ? [cached, ...preferred.filter((m) => m !== cached)] : preferred;
}

async function generate(model: string, prompt: string, options: AskOptions) {
  return fetch(`${API}/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: options.system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: options.schema,
        temperature: options.temperature ?? 0.4,
        maxOutputTokens: options.maxOutputTokens ?? 900,
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * Asks Gemini for structured JSON. Returns null (never throws) when AI is off,
 * unavailable or replies with something unusable.
 */
export async function askJson<T>(prompt: string, options: AskOptions): Promise<{ data: T; model: string } | null> {
  if (!aiEnabled) return null;

  const queue = candidates();
  const tried = new Set<string>();
  let lastProblem = "no model answered";

  while (queue.length) {
    const model = queue.shift()!;
    if (tried.has(model)) continue;
    tried.add(model);

    let res: Response;
    try {
      res = await generate(model, prompt, options);
    } catch (e) {
      lastProblem = e instanceof Error ? e.message : String(e);
      continue;
    }

    if (res.ok) {
      try {
        const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
        if (!text.trim()) {
          lastProblem = `${model} returned an empty reply`;
          continue;
        }
        cachedModel = { name: model, until: Date.now() + MODEL_CACHE_MS };
        await trackUsage("gemini", "calls");
        return { data: JSON.parse(text) as T, model };
      } catch (e) {
        lastProblem = `${model} sent unreadable JSON: ${e instanceof Error ? e.message : e}`;
        continue;
      }
    }

    const detail = (await res.text()).slice(0, 400);
    lastProblem = `${model} → ${res.status} ${detail}`;
    // "…no longer available to new users. Please update your code to use models/X"
    const suggested = detail.match(/use\s+models\/([A-Za-z0-9._-]+)/)?.[1];
    if (suggested && !tried.has(suggested)) queue.unshift(suggested);
    // 429 is a quota wall on the whole key, so trying other models is pointless.
    if (res.status === 429) {
      await trackUsage("gemini", "rate_limited");
      console.warn("[ai] rate limited:", detail);
      return null;
    }
  }

  await trackUsage("gemini", "failed");
  console.error("[ai] no usable model:", lastProblem);
  return null;
}

/* -------------------------------------------------------------------------- */
/* Embeddings                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Width of RagChunk.embedding. Every provider below must produce exactly this
 * many dimensions, including the offline fallback, or inserts will be rejected
 * by Postgres. Changing it means a migration that rebuilds the column.
 */
export const EMBEDDING_DIM = 768;

/**
 * Google shut `text-embedding-004` down on 14 January 2026, so the old default
 * 404s and every call falls through to {@link localEmbedding} — which matches
 * words, not meaning, and says so only in a log line.
 *
 * `gemini-embedding-001` runs until May 2028 and still accepts `taskType`. It
 * returns 3072 dimensions by default, so `outputDimensionality` has to stay set
 * to 768 to match the `vector(768)` column, and it does not renormalise a
 * truncated vector — `embedBatch` already does that itself.
 *
 * `gemini-embedding-2` is the newer model and renormalises on its own, but it
 * rejects `taskType` (the task goes in the text instead). Moving to it means
 * changing that and reindexing everything, so it is a deliberate job, not a
 * default. Override with GEMINI_EMBEDDING_MODEL when you do it.
 */
const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
/** Gemini rejects batches larger than this. */
const EMBED_BATCH = 100;

/** Name recorded on each indexed document, so a model change can be detected. */
export function embeddingModelName() {
  return aiEnabled ? env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL : "local-hash-768";
}

function l2Normalize(values: number[]): number[] {
  let norm = 0;
  for (const v of values) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return values.map((v) => v / norm);
}

function mix(vec: Float64Array, token: string, weight: number) {
  // Two independent FNV-1a hashes: one picks the bucket, the other the sign.
  let bucket = 2166136261;
  let sign = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) {
    const c = token.charCodeAt(i);
    bucket = Math.imul(bucket ^ c, 16777619);
    sign = Math.imul(sign ^ (c * (i + 1)), 16777619);
  }
  vec[(bucket >>> 0) % EMBEDDING_DIM] += ((sign & 1) === 0 ? 1 : -1) * weight;
}

/**
 * Feature-hashing embedding used when no Gemini key is set, so retrieval still
 * works end to end in development. It has no semantic understanding — it matches
 * shared words and character trigrams — but it keeps the same shape and scale as
 * the real thing, so nothing downstream has to know which one produced a vector.
 */
export function localEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const tokens = (text || "").toLowerCase().match(/[a-z0-9_+#.-]{2,}/g) ?? [];
  for (const token of tokens) {
    mix(vec, token, 1);
    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i++) mix(vec, token.slice(i, i + 3), 0.35);
    }
  }
  return l2Normalize(Array.from(vec));
}

async function embedBatch(texts: string[], model: string): Promise<number[][] | null> {
  const res = await fetch(`${API}/models/${model}:batchEmbedContents?key=${env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      requests: texts.map((text) => ({
        model: `models/${model}`,
        content: { parts: [{ text }] },
        taskType: "RETRIEVAL_DOCUMENT",
        outputDimensionality: EMBEDDING_DIM,
      })),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 429) await trackUsage("gemini", "rate_limited");
    console.warn(`[ai] embedding failed: ${res.status} ${detail}`);
    return null;
  }

  const body = (await res.json()) as { embeddings?: { values?: number[] }[] };
  const rows = body.embeddings ?? [];
  if (rows.length !== texts.length) {
    console.warn(`[ai] embedding returned ${rows.length} vectors for ${texts.length} texts`);
    return null;
  }
  const vectors = rows.map((r) => r.values ?? []);
  if (vectors.some((v) => v.length !== EMBEDDING_DIM)) {
    console.warn("[ai] embedding returned the wrong number of dimensions");
    return null;
  }
  return vectors.map(l2Normalize);
}

/**
 * Embeds a list of texts, in order. Falls back to {@link localEmbedding} for the
 * whole list when Gemini is off or unreachable, so indexing never half-succeeds
 * with two kinds of vector in one document.
 */
export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; model: string }> {
  if (texts.length === 0) return { vectors: [], model: embeddingModelName() };
  const cleaned = texts.map((t) => t.trim() || " ");

  if (aiEnabled) {
    const model = env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
    const out: number[][] = [];
    let ok = true;

    for (let i = 0; i < cleaned.length && ok; i += EMBED_BATCH) {
      const slice = cleaned.slice(i, i + EMBED_BATCH);
      try {
        const vectors = await embedBatch(slice, model);
        if (vectors) out.push(...vectors);
        else ok = false;
      } catch (e) {
        console.warn("[ai] embedding request threw:", e instanceof Error ? e.message : e);
        ok = false;
      }
    }

    if (ok) {
      await trackUsage("gemini", "embeddings", cleaned.length);
      return { vectors: out, model };
    }
    await trackUsage("gemini", "failed");
  }

  return { vectors: cleaned.map(localEmbedding), model: "local-hash-768" };
}

/** Embeds a search query. Uses the query task type, which scores better than the document one. */
export async function embedQuery(query: string): Promise<number[]> {
  const text = query.trim();
  if (!text) return new Array(EMBEDDING_DIM).fill(0);
  if (!aiEnabled) return localEmbedding(text);

  const model = env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
  try {
    const res = await fetch(`${API}/models/${model}:embedContent?key=${env.GEMINI_API_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: `models/${model}`,
        content: { parts: [{ text }] },
        taskType: "RETRIEVAL_QUERY",
        outputDimensionality: EMBEDDING_DIM,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) {
      const body = (await res.json()) as { embedding?: { values?: number[] } };
      const values = body.embedding?.values;
      if (values?.length === EMBEDDING_DIM) {
        await trackUsage("gemini", "embeddings");
        return l2Normalize(values);
      }
    }
  } catch (e) {
    console.warn("[ai] query embedding failed:", e instanceof Error ? e.message : e);
  }

  await trackUsage("gemini", "failed");
  return localEmbedding(text);
}
