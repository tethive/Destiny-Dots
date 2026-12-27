import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { AnswerOption, PrepDifficulty, TestSection } from "@/generated/prisma/enums";
import { db } from "@/lib/db";

/**
 * Written tests: aptitude, technical and HR papers drawn from the question bank.
 *
 * Two rules shape this file:
 *   - The paper is fixed at start. questionIds is a snapshot, so editing or
 *     retiring a question never rewrites a paper somebody is sitting.
 *   - Marking happens here, never in the browser. The client posts selected
 *     options; correct answers are never sent to it before submission.
 */

export const SECTION_LABELS: Record<TestSection, string> = {
  QUANTITATIVE: "Quantitative aptitude",
  LOGICAL: "Logical reasoning",
  VERBAL: "Verbal ability",
  DATA_INTERPRETATION: "Data interpretation",
  TECHNICAL: "Technical",
  HR: "HR and behavioural",
  GENERAL: "General",
};

export const SECTION_BLURBS: Partial<Record<TestSection, string>> = {
  QUANTITATIVE: "Percentages, ratios, probability, time and work, number systems.",
  LOGICAL: "Number series, syllogisms, seating arrangements, deductive puzzles.",
  VERBAL: "Reading comprehension, grammar correction, vocabulary.",
  DATA_INTERPRETATION: "Tables, charts, averages and multi-metric trends.",
  TECHNICAL: "Core computer science and role-specific fundamentals.",
  HR: "Motivation, teamwork and situational judgement.",
};

export const DIFFICULTY_BLURBS: Record<PrepDifficulty, string> = {
  EASY: "Foundational concepts and direct formula application.",
  MEDIUM: "Multi-step reasoning at placement standard.",
  HARD: "Competitive analytical and data-interpretation problems.",
};

/** Suggested minutes by difficulty, used to pre-fill the setup form. */
export const SUGGESTED_MINUTES: Record<PrepDifficulty, number> = { EASY: 15, MEDIUM: 20, HARD: 25 };

const MAX_QUESTIONS = 50;
const MAX_MINUTES = 180;
/** Grace period after the timer runs out, for a slow network on the last submit. */
const SUBMIT_GRACE_SECONDS = 30;

export type AttemptState = {
  /** questionId → chosen option. */
  answers: Record<string, AnswerOption>;
  markedForReview: string[];
  /** questionId → seconds. */
  timeSpent: Record<string, number>;
  currentIndex: number;
};

const EMPTY_STATE: AttemptState = { answers: {}, markedForReview: [], timeSpent: {}, currentIndex: 0 };

/** Narrows whatever is in the Json column to a usable state object. */
export function readState(value: unknown): AttemptState {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const raw = value as Partial<AttemptState>;
  return {
    answers: raw.answers && typeof raw.answers === "object" ? raw.answers : {},
    markedForReview: Array.isArray(raw.markedForReview) ? raw.markedForReview.map(String) : [],
    timeSpent: raw.timeSpent && typeof raw.timeSpent === "object" ? raw.timeSpent : {},
    currentIndex: Number.isFinite(raw.currentIndex) ? Number(raw.currentIndex) : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Browsing the bank                                                            */
/* -------------------------------------------------------------------------- */

export function listCategories() {
  return db.testCategory.findMany({ where: { isActive: true }, orderBy: [{ order: "asc" }, { name: "asc" }] });
}

export type SectionOverview = {
  section: TestSection;
  label: string;
  blurb: string;
  totalQuestions: number;
  attempts: number;
  bestScore: number;
  levels: Record<PrepDifficulty, { available: number; attempts: number; bestScore: number; minutes: number }>;
};

/**
 * What the student sees on the test home page: how much bank there is per
 * section and level, and how they have done so far. Counts are aggregated in
 * Postgres — the bank runs to thousands of rows and none of them need to travel.
 */
export async function sectionOverview(userId: string, categorySlug = "aptitude"): Promise<SectionOverview[]> {
  const category = await db.testCategory.findUnique({ where: { slug: categorySlug } });
  if (!category) return [];

  const [bank, attempts] = await Promise.all([
    db.testQuestion.groupBy({
      by: ["section", "difficulty"],
      where: { categoryId: category.id, isActive: true },
      _count: { _all: true },
    }),
    db.testAttempt.findMany({
      where: { userId, categoryId: category.id, status: "SUBMITTED" },
      select: { score: true, difficulty: true, sections: true },
    }),
  ]);

  const sections = [...new Set(bank.map((row) => row.section))];
  const levels: PrepDifficulty[] = ["EASY", "MEDIUM", "HARD"];

  return sections.map((section) => {
    const forSection = attempts.filter((a) => asSections(a.sections).includes(section));
    const levelMap = {} as SectionOverview["levels"];

    for (const level of levels) {
      const atLevel = forSection.filter((a) => a.difficulty === level);
      levelMap[level] = {
        available: bank.find((r) => r.section === section && r.difficulty === level)?._count._all ?? 0,
        attempts: atLevel.length,
        bestScore: atLevel.length ? Math.round(Math.max(...atLevel.map((a) => a.score))) : 0,
        minutes: SUGGESTED_MINUTES[level],
      };
    }

    return {
      section,
      label: SECTION_LABELS[section],
      blurb: SECTION_BLURBS[section] ?? "",
      totalQuestions: bank.filter((r) => r.section === section).reduce((sum, r) => sum + r._count._all, 0),
      attempts: forSection.length,
      bestScore: forSection.length ? Math.round(Math.max(...forSection.map((a) => a.score))) : 0,
      levels: levelMap,
    };
  });
}

/** Narrows the attempt's `sections` Json column back to a list of sections. */
export function asSections(value: unknown): TestSection[] {
  return Array.isArray(value) ? (value.filter((v) => typeof v === "string") as TestSection[]) : [];
}

/* -------------------------------------------------------------------------- */
/* Sitting a test                                                               */
/* -------------------------------------------------------------------------- */

export type StartTestInput = {
  categorySlug: string;
  sections: TestSection[];
  /** Empty means a mixed paper across all three levels. */
  difficulties: PrepDifficulty[];
  questionCount: number;
  durationMinutes: number;
  negativeMarking?: boolean;
  negativeMarkValue?: number;
  companyId?: string | null;
  roleId?: string | null;
  /** Narrow the paper to these topics — how the weak-topic drill is built. */
  topics?: string[];
  /** Only questions this student has bookmarked. */
  onlyBookmarked?: boolean;
  /** Only questions this student has previously got wrong. */
  onlyIncorrect?: boolean;
  /** Shown on the attempt so the review page can say why this paper exists. */
  label?: string | null;
};

export type StartTestResult =
  | { ok: true; attemptId: string }
  | { ok: false; error: string };

/**
 * Picks the paper and opens an attempt. Selection and shuffling happen in
 * Postgres: pulling the whole bank in to shuffle it costs a full table scan per
 * test started, and the bank is the largest table in the module.
 */
export async function startTest(userId: string, input: StartTestInput): Promise<StartTestResult> {
  const category = await db.testCategory.findUnique({ where: { slug: input.categorySlug } });
  if (!category) return { ok: false, error: "That test category no longer exists." };

  const wanted = Math.min(MAX_QUESTIONS, Math.max(1, Math.round(input.questionCount)));
  const minutes = Math.min(MAX_MINUTES, Math.max(1, Math.round(input.durationMinutes)));

  const open = await db.testAttempt.findFirst({
    where: { userId, status: "IN_PROGRESS", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (open) return { ok: false, error: "You already have a test in progress. Finish or abandon it first." };

  const [company, role] = await Promise.all([
    input.companyId ? db.interviewCompany.findUnique({ where: { id: input.companyId } }) : null,
    input.roleId ? db.interviewRole.findUnique({ where: { id: input.roleId } }) : null,
  ]);

  const sections = input.sections.length ? input.sections.map(String) : null;
  const difficulties = input.difficulties.length ? input.difficulties.map(String) : null;
  const topics = input.topics?.length ? input.topics : null;

  // Revision filters. Both are correlated subqueries rather than joins, so a
  // question still appears once however many times it has been answered.
  const bookmarkedOnly = input.onlyBookmarked
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "TestQuestionBookmark" b
         WHERE b."questionId" = "TestQuestion"."id" AND b."userId" = ${userId})`
    : Prisma.empty;
  const incorrectOnly = input.onlyIncorrect
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "TestAnswer" a
          JOIN "TestAttempt" t ON t."id" = a."attemptId"
         WHERE a."questionId" = "TestQuestion"."id"
           AND t."userId" = ${userId}
           AND t."status" = 'SUBMITTED'
           AND a."selectedOption" IS NOT NULL
           AND a."isCorrect" = false)`
    : Prisma.empty;

  // Questions tagged with the target company sort first, then the target role,
  // then at random — so two papers for the same setup are never identical.
  const picked = await db.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "TestQuestion"
    WHERE "categoryId" = ${category.id}
      AND "isActive" = true
      ${sections ? Prisma.sql`AND "section"::text = ANY(${sections})` : Prisma.empty}
      ${difficulties ? Prisma.sql`AND "difficulty"::text = ANY(${difficulties})` : Prisma.empty}
      ${topics ? Prisma.sql`AND "topic" = ANY(${topics})` : Prisma.empty}
      ${bookmarkedOnly}
      ${incorrectOnly}
    ORDER BY
      (CASE WHEN ${company?.name ?? null}::text IS NOT NULL
             AND "supportingData"->>'company' = ${company?.name ?? null}::text THEN 2 ELSE 0 END
     + CASE WHEN ${role?.title ?? null}::text IS NOT NULL
             AND "supportingData"->>'role' = ${role?.title ?? null}::text THEN 1 ELSE 0 END) DESC,
      random()
    LIMIT ${wanted}
  `;

  if (picked.length === 0) {
    if (input.onlyBookmarked) return { ok: false, error: "You haven't bookmarked any questions that match yet." };
    if (input.onlyIncorrect) return { ok: false, error: "Nothing to revise here — you haven't got any of these wrong." };
    if (topics) return { ok: false, error: "No questions left in the bank for those topics." };
    return { ok: false, error: "There are no questions in the bank for that combination yet." };
  }

  const now = new Date();
  const attempt = await db.testAttempt.create({
    data: {
      userId,
      categoryId: category.id,
      status: "IN_PROGRESS",
      companyId: company?.id ?? null,
      roleId: role?.id ?? null,
      difficulty: input.difficulties.length === 1 ? input.difficulties[0] : "MEDIUM",
      durationMinutes: minutes,
      negativeMarking: Boolean(input.negativeMarking),
      negativeMarkValue: Number(input.negativeMarkValue ?? 0.25),
      questionIds: picked.map((q) => q.id),
      sections: input.sections,
      totalQuestions: picked.length,
      maxMarks: picked.length,
      startedAt: now,
      expiresAt: new Date(now.getTime() + minutes * 60_000),
      autosaveState: EMPTY_STATE,
    },
    select: { id: true },
  });

  return { ok: true, attemptId: attempt.id };
}

/**
 * The paper as the candidate sees it: no correct option, no explanation.
 * Those columns are not selected at all, so they cannot leak into the HTML.
 */
export async function getPaper(userId: string, attemptId: string) {
  const attempt = await db.testAttempt.findFirst({
    where: { id: attemptId, userId },
    include: { category: true },
  });
  if (!attempt) return null;

  const ids = (attempt.questionIds ?? []) as string[];
  const questions = await db.testQuestion.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      section: true,
      topic: true,
      text: true,
      optionA: true,
      optionB: true,
      optionC: true,
      optionD: true,
      supportingData: true,
      difficulty: true,
      minutes: true,
    },
  });

  // findMany does not preserve the order of an `in` filter; the paper's does.
  const byId = new Map(questions.map((q) => [q.id, q]));
  return {
    attempt,
    state: readState(attempt.autosaveState),
    questions: ids.map((id) => byId.get(id)).filter((q): q is NonNullable<typeof q> => Boolean(q)),
    /** Computed here rather than in a page, so no component reads the clock while rendering. */
    secondsRemaining: attempt.expiresAt
      ? Math.max(0, Math.floor((attempt.expiresAt.getTime() - Date.now()) / 1000))
      : attempt.durationMinutes * 60,
  };
}

/** Stores answers in flight so a refresh, a flat battery or a dropped connection costs nothing. */
export async function saveProgress(userId: string, attemptId: string, state: AttemptState) {
  const attempt = await db.testAttempt.findFirst({
    where: { id: attemptId, userId, status: "IN_PROGRESS" },
    select: { id: true },
  });
  if (!attempt) return { ok: false as const, error: "This test is no longer open." };

  await db.testAttempt.update({
    where: { id: attempt.id },
    data: { autosaveState: state },
  });
  return { ok: true as const };
}

/* -------------------------------------------------------------------------- */
/* Marking                                                                      */
/* -------------------------------------------------------------------------- */

export type Marked = {
  score: number;
  rawMarks: number;
  maxMarks: number;
  accuracy: number;
  correctAnswers: number;
  totalQuestions: number;
  sectionScores: Record<string, number>;
  difficultyScores: Record<string, number>;
  weakTopics: string[];
};

/** A topic counts as weak below this share correct. */
export const WEAK_TOPIC_THRESHOLD = 0.6;

function percent(correct: number, total: number) {
  return total > 0 ? Number(((correct / total) * 100).toFixed(2)) : 0;
}

/**
 * Marks an attempt and closes it, in one transaction so a half-marked paper can
 * never be left behind. Submitting twice is a no-op: the second call finds no
 * attempt in progress and returns the first result.
 */
export async function submitTest(
  userId: string,
  attemptId: string,
  input: { state?: AttemptState; autoSubmitted?: boolean },
) {
  const attempt = await db.testAttempt.findFirst({ where: { id: attemptId, userId } });
  if (!attempt) return { ok: false as const, error: "That test attempt no longer exists." };
  if (attempt.status !== "IN_PROGRESS") return { ok: true as const, attemptId: attempt.id, alreadySubmitted: true };

  // The timer is authoritative here, not in the browser. Answers that arrive
  // after it has run out are kept, but the attempt is marked auto-submitted.
  const expired =
    attempt.expiresAt !== null && Date.now() > attempt.expiresAt.getTime() + SUBMIT_GRACE_SECONDS * 1000;

  const state = input.state ? readState(input.state) : readState(attempt.autosaveState);
  const ids = (attempt.questionIds ?? []) as string[];
  const questions = await db.testQuestion.findMany({
    where: { id: { in: ids } },
    select: { id: true, section: true, difficulty: true, topic: true, correctOption: true },
  });
  const byId = new Map(questions.map((q) => [q.id, q]));

  const marked = new Set(state.markedForReview);
  const tally = {
    section: new Map<string, { correct: number; total: number }>(),
    difficulty: new Map<string, { correct: number; total: number }>(),
    topic: new Map<string, { correct: number; total: number }>(),
  };
  const add = (map: Map<string, { correct: number; total: number }>, key: string, correct: boolean) => {
    const row = map.get(key) ?? { correct: 0, total: 0 };
    row.total++;
    if (correct) row.correct++;
    map.set(key, row);
  };

  let correctAnswers = 0;
  let rawMarks = 0;
  const answerRows: Prisma.TestAnswerCreateManyInput[] = [];

  for (const id of ids) {
    const question = byId.get(id);
    if (!question) continue;

    const selected = state.answers[id] ?? null;
    const isCorrect = selected !== null && selected === question.correctOption;

    let marksAwarded = 0;
    if (isCorrect) {
      correctAnswers++;
      marksAwarded = 1;
    } else if (selected !== null && attempt.negativeMarking) {
      // Only a wrong answer is penalised. Leaving a question blank never is.
      marksAwarded = -attempt.negativeMarkValue;
    }
    rawMarks += marksAwarded;

    add(tally.section, question.section, isCorrect);
    add(tally.difficulty, question.difficulty, isCorrect);
    add(tally.topic, question.topic || question.section, isCorrect);

    answerRows.push({
      attemptId: attempt.id,
      questionId: id,
      selectedOption: selected,
      isCorrect,
      markedForReview: marked.has(id),
      secondsSpent: Math.max(0, Math.round(Number(state.timeSpent[id] ?? 0))),
      marksAwarded,
    });
  }

  const total = ids.length;
  const result: Marked = {
    score: total > 0 ? Math.max(0, Number(((rawMarks / total) * 100).toFixed(2))) : 0,
    rawMarks: Number(rawMarks.toFixed(2)),
    maxMarks: total,
    accuracy: percent(correctAnswers, total),
    correctAnswers,
    totalQuestions: total,
    sectionScores: Object.fromEntries([...tally.section].map(([k, v]) => [k, percent(v.correct, v.total)])),
    difficultyScores: Object.fromEntries([...tally.difficulty].map(([k, v]) => [k, percent(v.correct, v.total)])),
    weakTopics: [...tally.topic]
      .filter(([, v]) => v.total > 0 && v.correct / v.total < WEAK_TOPIC_THRESHOLD)
      .map(([k]) => k),
  };

  // Time spent comes from our own clock, not the browser's. A client counter
  // resets whenever the tab is reloaded, which made a two-minute paper report
  // as under a minute. Capped at the paper's length, since an attempt left open
  // overnight and submitted inside the grace window did not take all night.
  const submittedAt = new Date();
  const secondsSpent = Math.min(
    attempt.durationMinutes * 60,
    Math.max(0, Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000)),
  );

  await db.$transaction([
    db.testAnswer.deleteMany({ where: { attemptId: attempt.id } }),
    db.testAnswer.createMany({ data: answerRows }),
    db.testAttempt.update({
      where: { id: attempt.id },
      data: { status: "SUBMITTED", submittedAt, secondsSpent, ...result },
    }),
  ]);

  return { ok: true as const, attemptId: attempt.id, autoSubmitted: Boolean(input.autoSubmitted) || expired, result };
}

/* -------------------------------------------------------------------------- */
/* Looking back                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Whether a paper was submitted by the clock rather than by the student. Derived
 * from the timestamps we already store, so the review page can say so without
 * the attempt carrying a separate flag.
 */
export function wasAutoSubmitted(attempt: { submittedAt: Date | null; expiresAt: Date | null }) {
  if (!attempt.submittedAt || !attempt.expiresAt) return false;
  return attempt.submittedAt.getTime() > attempt.expiresAt.getTime() + SUBMIT_GRACE_SECONDS * 1000;
}

/** The marked paper with correct answers and explanations, for review after submission. */
export async function getReview(userId: string, attemptId: string) {
  const attempt = await db.testAttempt.findFirst({
    where: { id: attemptId, userId, status: "SUBMITTED" },
    include: {
      category: true,
      company: { select: { name: true } },
      role: { select: { title: true } },
      answers: {
        include: {
          question: {
            select: {
              id: true,
              section: true,
              topic: true,
              text: true,
              optionA: true,
              optionB: true,
              optionC: true,
              optionD: true,
              correctOption: true,
              explanation: true,
              supportingData: true,
              difficulty: true,
            },
          },
        },
      },
    },
  });
  if (!attempt) return null;

  const order = new Map(((attempt.questionIds ?? []) as string[]).map((id, i) => [id, i]));
  attempt.answers.sort((a, b) => (order.get(a.questionId) ?? 0) - (order.get(b.questionId) ?? 0));
  return attempt;
}

export function listAttempts(userId: string, take = 20) {
  return db.testAttempt.findMany({
    where: { userId },
    orderBy: { startedAt: "desc" },
    take,
    select: {
      id: true,
      status: true,
      score: true,
      accuracy: true,
      correctAnswers: true,
      totalQuestions: true,
      difficulty: true,
      sections: true,
      secondsSpent: true,
      startedAt: true,
      submittedAt: true,
      category: { select: { name: true, slug: true } },
    },
  });
}

/**
 * Marks attempts whose timer ran out while the tab was closed. Run from the
 * cron task, so an abandoned test shows a real score instead of sitting open
 * and blocking the student from starting another.
 */
export async function expireStaleAttempts(graceMinutes = 10) {
  const cutoff = new Date(Date.now() - graceMinutes * 60_000);
  const stale = await db.testAttempt.findMany({
    where: { status: "IN_PROGRESS", expiresAt: { lt: cutoff } },
    select: { id: true, userId: true },
    take: 100,
  });

  let marked = 0;
  for (const attempt of stale) {
    const res = await submitTest(attempt.userId, attempt.id, { autoSubmitted: true });
    if (res.ok) marked++;
  }
  return marked;
}
