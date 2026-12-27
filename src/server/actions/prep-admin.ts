"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { indexDocument } from "@/server/prep/rag";

export type AdminResult = { ok: true; message?: string } | { ok: false; error: string };

const SECTIONS = ["QUANTITATIVE", "LOGICAL", "VERBAL", "DATA_INTERPRETATION", "TECHNICAL", "HR", "GENERAL"] as const;
const LEVELS = ["EASY", "MEDIUM", "HARD"] as const;
const TYPES = ["TECHNICAL", "HR", "MANAGERIAL", "MIXED"] as const;
const EXPERIENCE = ["FRESHER", "JUNIOR", "MID", "SENIOR"] as const;

const PATHS = ["/admin/interview", "/admin/interview/questions", "/interview", "/interview/tests", "/interview/mock"];
function refresh() {
  for (const path of PATHS) revalidatePath(path);
}

/* -------------------------------------------------------------------------- */
/* Written-test bank                                                            */
/* -------------------------------------------------------------------------- */

const testQuestionSchema = z.object({
  id: z.string().max(40).optional().nullable(),
  categoryId: z.string().min(1, "Pick a category"),
  section: z.enum(SECTIONS),
  topic: z.string().trim().max(80).optional().nullable(),
  text: z.string().trim().min(10, "Write the question").max(4000),
  optionA: z.string().trim().min(1, "Option A is empty").max(500),
  optionB: z.string().trim().min(1, "Option B is empty").max(500),
  optionC: z.string().trim().min(1, "Option C is empty").max(500),
  optionD: z.string().trim().min(1, "Option D is empty").max(500),
  correctOption: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().trim().max(4000).optional().nullable(),
  difficulty: z.enum(LEVELS),
  minutes: z.number().int().min(1).max(30),
  isActive: z.boolean(),
});

export async function saveTestQuestion(input: z.infer<typeof testQuestionSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = testQuestionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, topic, explanation, ...rest } = parsed.data;

  const data = { ...rest, topic: topic || null, explanation: explanation || null, isSample: false };
  if (id) await db.testQuestion.update({ where: { id }, data });
  else await db.testQuestion.create({ data });

  refresh();
  return { ok: true, message: id ? "Question updated." : "Question added." };
}

export async function setTestQuestionActive(id: string, isActive: boolean): Promise<AdminResult> {
  await requireAdmin();
  await db.testQuestion.update({ where: { id }, data: { isActive } });
  refresh();
  return { ok: true, message: isActive ? "Question is live." : "Question hidden from new papers." };
}

export async function deleteTestQuestion(id: string): Promise<AdminResult> {
  await requireAdmin();
  // Answers reference the question, so a used one is retired rather than
  // deleted — removing it would rewrite the papers students have already sat.
  const used = await db.testAnswer.count({ where: { questionId: id } });
  if (used > 0) {
    await db.testQuestion.update({ where: { id }, data: { isActive: false } });
    refresh();
    return { ok: true, message: `Used in ${used} past paper${used === 1 ? "" : "s"}, so it has been retired instead of deleted.` };
  }

  await db.testQuestion.delete({ where: { id } });
  refresh();
  return { ok: true, message: "Question deleted." };
}

/* -------------------------------------------------------------------------- */
/* Interview question bank                                                      */
/* -------------------------------------------------------------------------- */

const interviewQuestionSchema = z.object({
  id: z.string().max(40).optional().nullable(),
  type: z.enum(TYPES),
  text: z.string().trim().min(10, "Write the question").max(1000),
  topic: z.string().trim().max(80).optional().nullable(),
  domainTags: z.array(z.string().trim().max(40)).max(12),
  difficulty: z.enum(LEVELS),
  isActive: z.boolean(),
});

export async function saveInterviewQuestion(input: z.infer<typeof interviewQuestionSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = interviewQuestionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, topic, ...rest } = parsed.data;

  const data = { ...rest, topic: topic || null, isSample: false };
  if (id) await db.interviewQuestion.update({ where: { id }, data });
  else await db.interviewQuestion.create({ data });

  refresh();
  return { ok: true, message: id ? "Question updated." : "Question added." };
}

export async function deleteInterviewQuestion(id: string): Promise<AdminResult> {
  await requireAdmin();
  await db.interviewQuestion.delete({ where: { id } });
  refresh();
  return { ok: true, message: "Question deleted." };
}

/* -------------------------------------------------------------------------- */
/* Companies and roles                                                          */
/* -------------------------------------------------------------------------- */

const companySchema = z.object({
  id: z.string().max(40).optional().nullable(),
  name: z.string().trim().min(2, "Name the company").max(80),
  industry: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  interviewStyle: z.string().trim().max(2000).optional().nullable(),
  isActive: z.boolean(),
});

export async function saveCompany(input: z.infer<typeof companySchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = companySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, ...rest } = parsed.data;

  const data = {
    ...rest,
    industry: rest.industry || null,
    description: rest.description || null,
    interviewStyle: rest.interviewStyle || null,
    isSample: false,
  };

  const clash = await db.interviewCompany.findFirst({ where: { name: data.name, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) return { ok: false, error: "A company with that name already exists." };

  if (id) await db.interviewCompany.update({ where: { id }, data });
  else await db.interviewCompany.create({ data });

  refresh();
  return { ok: true, message: id ? "Company updated." : "Company added." };
}

export async function deleteCompany(id: string): Promise<AdminResult> {
  await requireAdmin();
  // Sessions keep a nullable companyId, so this never orphans a student's round.
  await db.interviewCompany.delete({ where: { id } });
  refresh();
  return { ok: true, message: "Company deleted. Past rounds keep their transcripts." };
}

const roleSchema = z.object({
  id: z.string().max(40).optional().nullable(),
  title: z.string().trim().min(2, "Name the role").max(80),
  description: z.string().trim().max(1000).optional().nullable(),
  keySkills: z.array(z.string().trim().max(60)).max(30),
  levels: z.array(z.enum(EXPERIENCE)).max(4),
  isActive: z.boolean(),
});

export async function saveRole(input: z.infer<typeof roleSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = roleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, ...rest } = parsed.data;

  const data = { ...rest, description: rest.description || null, isSample: false };
  const clash = await db.interviewRole.findFirst({ where: { title: data.title, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) return { ok: false, error: "A role with that title already exists." };

  if (id) await db.interviewRole.update({ where: { id }, data });
  else await db.interviewRole.create({ data });

  refresh();
  return { ok: true, message: id ? "Role updated." : "Role added." };
}

export async function deleteRole(id: string): Promise<AdminResult> {
  await requireAdmin();
  await db.interviewRole.delete({ where: { id } });
  refresh();
  return { ok: true, message: "Role deleted." };
}

/* -------------------------------------------------------------------------- */
/* Knowledge base                                                               */
/* -------------------------------------------------------------------------- */

const knowledgeSchema = z.object({
  id: z.string().max(40).optional().nullable(),
  title: z.string().trim().min(3, "Give it a title").max(200),
  topic: z.string().trim().max(80).optional().nullable(),
  type: z.enum(TYPES).optional().nullable(),
  company: z.string().trim().max(80).optional().nullable(),
  role: z.string().trim().max(80).optional().nullable(),
  sourceUrl: z.string().trim().url("That isn't a valid URL").max(500).optional().or(z.literal("")),
  content: z.string().trim().min(50, "Write at least a paragraph").max(100_000),
  isActive: z.boolean(),
});

/**
 * Saves a knowledge document and re-embeds it. Indexing happens here rather
 * than in a background job so an admin knows immediately whether it worked —
 * a document that silently failed to index is worse than one that never saved.
 */
export async function saveKnowledge(input: z.infer<typeof knowledgeSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = knowledgeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { id, ...rest } = parsed.data;

  const data = {
    ...rest,
    topic: rest.topic || null,
    type: rest.type || null,
    company: rest.company || null,
    role: rest.role || null,
    sourceUrl: rest.sourceUrl || null,
    isSample: false,
  };

  const row = id
    ? await db.interviewKnowledge.update({ where: { id }, data })
    : await db.interviewKnowledge.create({ data });

  if (!row.isActive) {
    // Inactive documents must not stay searchable.
    await db.ragDocument.deleteMany({ where: { sourceRef: `knowledge:${row.id}` } });
    refresh();
    return { ok: true, message: "Saved and removed from search." };
  }

  const indexed = await indexDocument({
    title: row.title,
    content: row.content,
    documentType: "knowledge",
    sourceRef: `knowledge:${row.id}`,
    topic: row.topic,
    company: row.company,
    role: row.role,
  });

  refresh();
  if (!indexed) return { ok: true, message: "Saved, but it could not be indexed for search. Check the AI configuration." };
  return { ok: true, message: indexed.reindexed ? "Saved and re-indexed for search." : "Saved. The text did not change, so the index was left alone." };
}

export async function deleteKnowledge(id: string): Promise<AdminResult> {
  await requireAdmin();
  await db.ragDocument.deleteMany({ where: { sourceRef: `knowledge:${id}` } });
  await db.interviewKnowledge.delete({ where: { id } });
  refresh();
  return { ok: true, message: "Document and its search index deleted." };
}

/* -------------------------------------------------------------------------- */
/* AI configuration                                                             */
/* -------------------------------------------------------------------------- */

const weightsSchema = z.record(z.string().trim().min(1).max(40), z.number().min(0).max(10));

const aiConfigSchema = z.object({
  maxQuestions: z.number().int().min(3).max(12),
  sessionDurationMinutes: z.number().int().min(5).max(90),
  maxTokensPerCall: z.number().int().min(256).max(8192),
  sessionRecoveryHours: z.number().int().min(1).max(168),
  rubricVersion: z.string().trim().min(1).max(20),
  technicalRubricWeights: weightsSchema,
  hrRubricWeights: weightsSchema,
});

export async function saveAiConfig(input: z.infer<typeof aiConfigSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = aiConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const existing = await db.interviewAiConfig.findFirst({ where: { isActive: true }, select: { id: true } });
  if (existing) await db.interviewAiConfig.update({ where: { id: existing.id }, data: parsed.data });
  else await db.interviewAiConfig.create({ data: { ...parsed.data, isActive: true } });

  refresh();
  return {
    ok: true,
    message: "Saved. Rounds already in progress keep the settings they started with.",
  };
}

/* -------------------------------------------------------------------------- */
/* Reported questions                                                           */
/* -------------------------------------------------------------------------- */

const resolveSchema = z.object({
  reportId: z.string().trim().min(1).max(40),
  action: z.enum(["RESOLVED", "DISMISSED"]),
  resolution: z.string().trim().max(500).optional(),
  /** Hide the question at the same time, for a fault that needs a rewrite. */
  retireQuestion: z.boolean().optional(),
});

export async function resolveQuestionReport(input: z.infer<typeof resolveSchema>): Promise<AdminResult> {
  const admin = await requireAdmin();
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const report = await db.testQuestionReport.findUnique({
    where: { id: parsed.data.reportId },
    select: { id: true, questionId: true },
  });
  if (!report) return { ok: false, error: "That report has already gone." };

  await db.$transaction(async (tx) => {
    await tx.testQuestionReport.update({
      where: { id: report.id },
      data: {
        status: parsed.data.action,
        resolution: parsed.data.resolution || null,
        resolvedAt: new Date(),
        resolvedById: admin.id,
      },
    });
    if (parsed.data.retireQuestion) {
      // Hidden, never deleted: papers already sat reference this question and
      // their review pages must keep rendering exactly as they were marked.
      await tx.testQuestion.update({ where: { id: report.questionId }, data: { isActive: false } });
    }
  });

  refresh();
  revalidatePath("/admin/interview/reports");
  return { ok: true, message: parsed.data.retireQuestion ? "Resolved, and the question is hidden." : "Resolved." };
}

/* -------------------------------------------------------------------------- */
/* Prep packs                                                                   */
/* -------------------------------------------------------------------------- */

const packSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lower-case words joined by hyphens, e.g. tcs-nqt"),
  name: z.string().trim().min(2).max(80),
  tagline: z.string().trim().max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  companyId: z.string().max(40).optional().nullable(),
  categorySlug: z.string().trim().min(1).max(40).default("aptitude"),
  sections: z.array(z.enum(SECTIONS)).max(7),
  difficulties: z.array(z.enum(LEVELS)).max(3),
  questionCount: z.number().int().min(5).max(50),
  durationMinutes: z.number().int().min(5).max(180),
  negativeMarking: z.boolean().default(true),
  interviewType: z.enum(TYPES).optional().nullable(),
  topics: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});

export async function savePrepPack(input: z.infer<typeof packSchema>): Promise<AdminResult> {
  await requireAdmin();
  const parsed = packSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { slug, ...rest } = parsed.data;

  const data = {
    ...rest,
    tagline: rest.tagline || null,
    description: rest.description || null,
    companyId: rest.companyId || null,
    interviewType: rest.interviewType || null,
  };

  await db.prepPack.upsert({ where: { slug }, create: { slug, ...data }, update: data });
  refresh();
  revalidatePath("/interview/packs");
  return { ok: true, message: "Pack saved." };
}

export async function deletePrepPack(slug: string): Promise<AdminResult> {
  await requireAdmin();
  if (!slug) return { ok: false, error: "Unknown pack." };
  // A pack holds no student data of its own — it is a saved set of settings —
  // so unlike a question it is safe to remove outright.
  await db.prepPack.delete({ where: { slug } }).catch(() => null);
  refresh();
  revalidatePath("/interview/packs");
  return { ok: true, message: "Pack deleted." };
}

/* -------------------------------------------------------------------------- */
/* Bulk question upload                                                         */
/* -------------------------------------------------------------------------- */

export type BulkResult =
  | { ok: true; created: number; skipped: number; problems: string[] }
  | { ok: false; error: string };

const MAX_BULK_ROWS = 1000;

/**
 * Imports questions from pasted CSV.
 *
 * CSV text rather than a spreadsheet upload: the module this came from parsed
 * .xlsx with a library that is unmaintained and carries a prototype-pollution
 * advisory, and a question bank is not worth that. A paste also lets an admin
 * see exactly what they are importing.
 *
 * Expected columns, in any order, header row required:
 *   section, topic, question, optionA, optionB, optionC, optionD,
 *   answer (A-D), explanation, difficulty, minutes
 */
export async function bulkUploadQuestions(categorySlug: string, csv: string): Promise<BulkResult> {
  await requireAdmin();
  if (!csv?.trim()) return { ok: false, error: "Paste some CSV first." };
  if (csv.length > 2_000_000) return { ok: false, error: "That's too much at once — split it into smaller batches." };

  const category = await db.testCategory.findUnique({ where: { slug: categorySlug }, select: { id: true } });
  if (!category) return { ok: false, error: "Unknown category." };

  const rows = parseCsv(csv);
  if (rows.length < 2) return { ok: false, error: "No data rows found under the header." };

  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, ""));
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  const idx = {
    section: col("section"),
    topic: col("topic"),
    text: col("question", "text"),
    a: col("optiona", "a"),
    b: col("optionb", "b"),
    c: col("optionc", "c"),
    d: col("optiond", "d"),
    answer: col("answer", "correct", "correctoption"),
    explanation: col("explanation", "solution"),
    difficulty: col("difficulty", "level"),
    minutes: col("minutes", "time"),
  };

  for (const [name, i] of [["question", idx.text], ["optionA", idx.a], ["optionB", idx.b], ["optionC", idx.c], ["optionD", idx.d], ["answer", idx.answer]] as const) {
    if (i === -1) return { ok: false, error: `The header is missing a "${name}" column.` };
  }

  const body = rows.slice(1).filter((r) => r.some((cell) => cell.trim()));
  if (body.length > MAX_BULK_ROWS) {
    return { ok: false, error: `That's ${body.length} rows — import at most ${MAX_BULK_ROWS} at a time.` };
  }

  const problems: string[] = [];
  const payload: {
    categoryId: string; section: (typeof SECTIONS)[number]; topic: string | null; text: string;
    optionA: string; optionB: string; optionC: string; optionD: string;
    correctOption: "A" | "B" | "C" | "D"; explanation: string | null;
    difficulty: (typeof LEVELS)[number]; minutes: number;
  }[] = [];

  body.forEach((row, n) => {
    const line = n + 2;
    const get = (i: number) => (i === -1 ? "" : (row[i] ?? "").trim());
    const text = get(idx.text);
    const options = [get(idx.a), get(idx.b), get(idx.c), get(idx.d)];
    const answer = get(idx.answer).toUpperCase().slice(0, 1);

    if (!text) return void problems.push(`Line ${line}: no question text.`);
    if (options.some((o) => !o)) return void problems.push(`Line ${line}: all four options are required.`);
    if (!["A", "B", "C", "D"].includes(answer)) return void problems.push(`Line ${line}: answer must be A, B, C or D.`);

    const sectionRaw = get(idx.section).toUpperCase().replace(/[\s-]+/g, "_");
    const section = (SECTIONS as readonly string[]).includes(sectionRaw)
      ? (sectionRaw as (typeof SECTIONS)[number])
      : "GENERAL";
    const levelRaw = get(idx.difficulty).toUpperCase();
    const difficulty = (LEVELS as readonly string[]).includes(levelRaw)
      ? (levelRaw as (typeof LEVELS)[number])
      : "MEDIUM";
    const minutes = Math.min(10, Math.max(1, Number(get(idx.minutes)) || 1));

    payload.push({
      categoryId: category.id,
      section,
      topic: get(idx.topic) || null,
      text,
      optionA: options[0], optionB: options[1], optionC: options[2], optionD: options[3],
      correctOption: answer as "A" | "B" | "C" | "D",
      explanation: get(idx.explanation) || null,
      difficulty,
      minutes,
    });
  });

  if (payload.length === 0) {
    return { ok: false, error: `Nothing could be imported. ${problems[0] ?? ""}`.trim() };
  }

  const created = await db.testQuestion.createMany({ data: payload });
  refresh();
  return {
    ok: true,
    created: created.count,
    skipped: problems.length,
    problems: problems.slice(0, 20),
  };
}

/**
 * A small CSV reader that handles quoted fields, embedded commas and newlines.
 * Written here rather than pulled in, so the import path adds no dependency.
 */
function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const text = input.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ",") { row.push(field); field = ""; continue; }
    if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; continue; }
    field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
