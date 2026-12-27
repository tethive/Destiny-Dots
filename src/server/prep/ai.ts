import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { askJson } from "@/lib/ai";
import { db } from "@/lib/db";

/**
 * The interview AI's shared plumbing: its settings, a reply cache, and a
 * wrapper that validates whatever the model sends back.
 *
 * `askJson` already forces JSON with a Gemini response schema and falls back
 * across models, but a schema is a request, not a guarantee — a field can come
 * back empty, out of range or missing. Everything here goes through Zod before
 * the caller sees it, so a malformed reply is treated the same as no reply:
 * the caller uses its own fallback.
 */

/** Interview settings, created on first use so a fresh install just works. */
export async function getAiConfig() {
  const existing = await db.interviewAiConfig.findFirst({ where: { isActive: true }, orderBy: { updatedAt: "desc" } });
  if (existing) return existing;
  return db.interviewAiConfig.create({
    data: {
      technicalRubricWeights: { technicalAccuracy: 0.35, problemSolving: 0.25, depth: 0.2, clarity: 0.2 },
      hrRubricWeights: { communication: 0.3, structure: 0.25, selfAwareness: 0.2, roleFit: 0.25 },
    },
  });
}

/** Rubric weights for a round, falling back to equal weighting if an admin clears them. */
export function rubricWeights(config: { technicalRubricWeights: unknown; hrRubricWeights: unknown }, isBehavioural: boolean) {
  const raw = isBehavioural ? config.hrRubricWeights : config.technicalRubricWeights;
  const weights: Record<string, number> = {};
  if (raw && typeof raw === "object") {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "number" && value > 0) weights[key] = value;
    }
  }
  return weights;
}

/* -------------------------------------------------------------------------- */
/* Reply cache                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Only for replies that depend on nothing but their input — an explanation of a
 * fixed question, say. Never for interview questions or evaluations, which are
 * personal and must not be served to a second student.
 */
export function cacheKey(prefix: string, payload: unknown) {
  return `${prefix}:${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 40)}`;
}

export async function readCache<T>(key: string): Promise<T | null> {
  try {
    const row = await db.aiCache.findUnique({ where: { cacheKey: key } });
    if (!row) return null;
    if (row.expiresAt < new Date()) {
      await db.aiCache.delete({ where: { cacheKey: key } }).catch(() => {});
      return null;
    }
    return row.value as T;
  } catch {
    return null;
  }
}

export async function writeCache(key: string, value: unknown, ttlSeconds = 7 * 86_400) {
  try {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    await db.aiCache.upsert({
      where: { cacheKey: key },
      update: { value: value as object, expiresAt },
      create: { cacheKey: key, value: value as object, expiresAt },
    });
  } catch {
    // A cache miss is cheaper than a failed request.
  }
}

/** Removes expired rows. Called from the maintenance cron. */
export async function pruneCache() {
  const { count } = await db.aiCache.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return count;
}

/* -------------------------------------------------------------------------- */
/* Asking                                                                       */
/* -------------------------------------------------------------------------- */

/** Gemini response schemas are an OpenAPI subset: object/array/string/number/boolean. */
export type GeminiSchema = Record<string, unknown>;

export const str = (description?: string): GeminiSchema => ({ type: "string", ...(description ? { description } : {}) });
export const num = (description?: string): GeminiSchema => ({ type: "number", ...(description ? { description } : {}) });
export const bool = (): GeminiSchema => ({ type: "boolean" });
export const arr = (items: GeminiSchema): GeminiSchema => ({ type: "array", items });
export const obj = (properties: Record<string, GeminiSchema>, required?: string[]): GeminiSchema => ({
  type: "object",
  properties,
  ...(required ? { required } : {}),
});

/**
 * Asks for structured JSON and validates it. Returns null — never throws — when
 * AI is off, the request fails, or the reply does not match the schema, so
 * every caller is forced to have a fallback.
 */
export async function askStructured<T>(options: {
  system: string;
  prompt: string;
  responseSchema: GeminiSchema;
  validate: z.ZodType<T>;
  temperature?: number;
  maxOutputTokens?: number;
  /** Set only for replies safe to share between students. */
  cache?: { key: string; ttlSeconds?: number };
}): Promise<{ data: T; model: string; cached: boolean } | null> {
  if (options.cache) {
    const hit = await readCache<{ data: T; model: string }>(options.cache.key);
    if (hit) {
      const revalidated = options.validate.safeParse(hit.data);
      if (revalidated.success) return { data: revalidated.data, model: hit.model, cached: true };
    }
  }

  const reply = await askJson<unknown>(options.prompt, {
    system: options.system,
    schema: options.responseSchema,
    temperature: options.temperature,
    maxOutputTokens: options.maxOutputTokens,
  });
  if (!reply) return null;

  const parsed = options.validate.safeParse(reply.data);
  if (!parsed.success) {
    console.warn("[prep/ai] reply did not match the schema:", parsed.error.issues.map((i) => i.path.join(".")).join(", "));
    return null;
  }

  if (options.cache) {
    await writeCache(options.cache.key, { data: parsed.data, model: reply.model }, options.cache.ttlSeconds);
  }
  return { data: parsed.data, model: reply.model, cached: false };
}
