import "server-only";

import { db } from "@/lib/db";
import { Prisma, type QuestionReportReason, type TestSection, type PrepDifficulty } from "@/generated/prisma/client";
import { SECTION_LABELS } from "@/server/prep/tests";

/**
 * The things a student does around a paper rather than inside one: keeping a
 * question, telling us one is broken, and the ready-made revision plans.
 */

export const REPORT_REASONS: Record<QuestionReportReason, string> = {
  WRONG_ANSWER: "The marked answer is wrong",
  UNCLEAR: "The question is unclear or ambiguous",
  TYPO: "There is a typo or formatting fault",
  DUPLICATE: "I have seen this question already",
  OFF_TOPIC: "It does not belong in this section",
  OTHER: "Something else",
};

// ---------------------------------------------------------------------------
// Bookmarks
// ---------------------------------------------------------------------------

export async function toggleBookmark(userId: string, questionId: string) {
  const existing = await db.testQuestionBookmark.findUnique({
    where: { userId_questionId: { userId, questionId } },
    select: { userId: true },
  });

  if (existing) {
    await db.testQuestionBookmark.delete({ where: { userId_questionId: { userId, questionId } } });
    return { bookmarked: false };
  }

  // The question must exist and be real before we let it be saved, so a
  // crafted id cannot plant rows that break the bookmarks page later.
  const question = await db.testQuestion.findUnique({ where: { id: questionId }, select: { id: true } });
  if (!question) return { bookmarked: false, error: "That question no longer exists." };

  await db.testQuestionBookmark.create({ data: { userId, questionId } });
  return { bookmarked: true };
}

export async function bookmarkedIds(userId: string, questionIds: string[]) {
  if (questionIds.length === 0) return new Set<string>();
  const rows = await db.testQuestionBookmark.findMany({
    where: { userId, questionId: { in: questionIds } },
    select: { questionId: true },
  });
  return new Set(rows.map((r) => r.questionId));
}

/** The bookmarks page. Answers and explanations are included: this is revision. */
export async function listBookmarks(userId: string, take = 100) {
  const rows = await db.testQuestionBookmark.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      createdAt: true,
      note: true,
      question: {
        select: {
          id: true,
          text: true,
          optionA: true,
          optionB: true,
          optionC: true,
          optionD: true,
          correctOption: true,
          explanation: true,
          supportingData: true,
          section: true,
          topic: true,
          difficulty: true,
          isActive: true,
        },
      },
    },
  });

  return rows.map((r) => ({
    ...r.question,
    sectionLabel: SECTION_LABELS[r.question.section] ?? r.question.section,
    savedAt: r.createdAt,
    note: r.note,
  }));
}

export function countBookmarks(userId: string) {
  return db.testQuestionBookmark.count({ where: { userId } });
}

// ---------------------------------------------------------------------------
// Question reports
// ---------------------------------------------------------------------------

/**
 * A student flagging a broken question.
 *
 * One report per student per question — the unique constraint does that — so
 * the admin queue shows how many distinct people hit a problem rather than how
 * many times one frustrated person pressed the button.
 */
export async function reportQuestion(
  userId: string,
  questionId: string,
  reason: QuestionReportReason,
  note?: string,
) {
  const question = await db.testQuestion.findUnique({ where: { id: questionId }, select: { id: true } });
  if (!question) return { ok: false as const, error: "That question no longer exists." };

  await db.testQuestionReport.upsert({
    where: { questionId_userId: { questionId, userId } },
    create: { questionId, userId, reason, note: note?.slice(0, 500) || null },
    update: { reason, note: note?.slice(0, 500) || null, status: "OPEN", resolution: null, resolvedAt: null },
  });
  return { ok: true as const };
}

/** The admin queue, worst first: most-reported questions at the top. */
export async function listReports(status: "OPEN" | "RESOLVED" | "DISMISSED" = "OPEN", take = 100) {
  return db.testQuestionReport.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      reason: true,
      note: true,
      status: true,
      resolution: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true } },
      question: {
        select: {
          id: true,
          text: true,
          optionA: true,
          optionB: true,
          optionC: true,
          optionD: true,
          correctOption: true,
          explanation: true,
          section: true,
          topic: true,
          isActive: true,
          category: { select: { name: true } },
        },
      },
    },
  });
}

export function countOpenReports() {
  return db.testQuestionReport.count({ where: { status: "OPEN" } });
}

// ---------------------------------------------------------------------------
// Question quality — which questions the bank got wrong
// ---------------------------------------------------------------------------

export type QualityRow = {
  id: string;
  text: string;
  topic: string | null;
  section: TestSection;
  sectionLabel: string;
  difficulty: PrepDifficulty;
  attempts: number;
  correct: number;
  accuracy: number;
  reports: number;
  isActive: boolean;
};

/**
 * Questions that look wrong, judged by how students actually did on them.
 *
 * Two shapes matter and they are opposite faults:
 *   - "trick": almost everyone gets it wrong. Usually the marked answer is
 *     wrong, or the wording is ambiguous.
 *   - "free": everyone gets it right. It is not testing anything.
 *
 * Both need a minimum number of attempts, because three students is not
 * evidence about a question.
 */
export async function questionQuality(
  kind: "trick" | "free" | "reported",
  minAttempts = 8,
  take = 50,
): Promise<QualityRow[]> {
  const having =
    kind === "trick"
      ? Prisma.sql`HAVING COUNT(a.*) >= ${minAttempts}
                      AND (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(a.*) <= 0.25`
      : kind === "free"
        ? Prisma.sql`HAVING COUNT(a.*) >= ${minAttempts}
                        AND (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(a.*) >= 0.97`
        : Prisma.sql`HAVING COUNT(DISTINCT r."id") > 0`;

  const order =
    kind === "free"
      ? Prisma.sql`ORDER BY (COUNT(*) FILTER (WHERE a."isCorrect"))::float / NULLIF(COUNT(a.*),0) DESC NULLS LAST, COUNT(a.*) DESC`
      : kind === "trick"
        ? Prisma.sql`ORDER BY (COUNT(*) FILTER (WHERE a."isCorrect"))::float / NULLIF(COUNT(a.*),0) ASC NULLS LAST, COUNT(a.*) DESC`
        : Prisma.sql`ORDER BY COUNT(DISTINCT r."id") DESC, COUNT(a.*) DESC`;

  const rows = await db.$queryRaw<
    {
      id: string;
      text: string;
      topic: string | null;
      section: TestSection;
      difficulty: PrepDifficulty;
      attempts: bigint;
      correct: bigint;
      reports: bigint;
      isActive: boolean;
    }[]
  >(Prisma.sql`
    SELECT q."id", q."text", q."topic", q."section", q."difficulty", q."isActive",
           COUNT(a.*) AS attempts,
           COUNT(*) FILTER (WHERE a."isCorrect") AS correct,
           COUNT(DISTINCT r."id") AS reports
      FROM "TestQuestion" q
      LEFT JOIN "TestAnswer" a
        ON a."questionId" = q."id" AND a."selectedOption" IS NOT NULL
      LEFT JOIN "TestQuestionReport" r
        ON r."questionId" = q."id" AND r."status" = 'OPEN'
     GROUP BY q."id"
     ${having}
     ${order}
     LIMIT ${take}
  `);

  return rows.map((r) => {
    const attempts = Number(r.attempts);
    const correct = Number(r.correct);
    return {
      id: r.id,
      text: r.text,
      topic: r.topic,
      section: r.section,
      sectionLabel: SECTION_LABELS[r.section] ?? r.section,
      difficulty: r.difficulty,
      attempts,
      correct,
      accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
      reports: Number(r.reports),
      isActive: r.isActive,
    };
  });
}

// ---------------------------------------------------------------------------
// Prep packs
// ---------------------------------------------------------------------------

export function listPacks() {
  return db.prepPack.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      slug: true,
      name: true,
      tagline: true,
      description: true,
      categorySlug: true,
      sections: true,
      difficulties: true,
      questionCount: true,
      durationMinutes: true,
      negativeMarking: true,
      interviewType: true,
      topics: true,
      company: { select: { id: true, name: true, interviewStyle: true } },
    },
  });
}

export function getPack(slug: string) {
  return db.prepPack.findFirst({
    where: { slug, isActive: true },
    select: {
      slug: true,
      name: true,
      tagline: true,
      description: true,
      categorySlug: true,
      sections: true,
      difficulties: true,
      questionCount: true,
      durationMinutes: true,
      negativeMarking: true,
      interviewType: true,
      interviewRoleId: true,
      topics: true,
      companyId: true,
      company: { select: { id: true, name: true, interviewStyle: true } },
    },
  });
}

export function listPacksForAdmin() {
  return db.prepPack.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { company: { select: { id: true, name: true } } },
  });
}
