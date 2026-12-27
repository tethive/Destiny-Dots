import "server-only";

import { db } from "@/lib/db";
import type { ReportPdfData } from "@/components/prep/report-pdf";
import { INTERVIEW_TYPE_LABELS, ratingBand } from "@/server/prep/interviews";
import { SECTION_LABELS, asSections, wasAutoSubmitted } from "@/server/prep/tests";

/** Taking work out of the app: a report to hand over, a spreadsheet to keep. */

const DAY = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

function minutesLabel(seconds: number) {
  if (seconds < 60) return "under a minute";
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** Turns a question-breakdown row into something typed, whatever the AI wrote. */
function breakdownMap(raw: unknown) {
  const map = new Map<number, { score: number | null; comment: string | null }>();
  if (!Array.isArray(raw)) return map;
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const order = typeof r.order === "number" ? r.order : null;
    if (order === null) continue;
    map.set(order, {
      score: typeof r.score === "number" ? r.score : null,
      comment: typeof r.comment === "string" ? r.comment : null,
    });
  }
  return map;
}

function dimensionLabel(key: string) {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

/**
 * Everything the PDF needs, or null if this round is not the caller's.
 * Ownership is checked here rather than in the route, so every caller gets it.
 */
export async function reportPdfData(userId: string, sessionId: string): Promise<ReportPdfData | null> {
  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: {
      company: { select: { name: true } },
      role: { select: { title: true } },
      answers: { orderBy: { order: "asc" } },
      report: true,
      user: { select: { name: true, email: true } },
    },
  });
  if (!session) return null;

  const marks = breakdownMap(session.report?.questionBreakdown);
  const answered = session.answers.filter((a) => (a.answerText ?? "").trim().length > 0).length;

  // A report row exists even for an unmarked round, so "marked" is decided by
  // whether there is actually a score behind it, not by the row's presence.
  const isMarked = Boolean(session.report && session.report.overallScore > 0);

  const dimensions: { label: string; score: number }[] = [];
  const dims = session.report?.dimensionScores;
  if (dims && typeof dims === "object" && !Array.isArray(dims)) {
    for (const [key, value] of Object.entries(dims as Record<string, unknown>)) {
      if (typeof value === "number") dimensions.push({ label: dimensionLabel(key), score: value });
    }
  }

  return {
    candidateName: session.user.name || session.user.email || "Candidate",
    interviewType: INTERVIEW_TYPE_LABELS[session.type] ?? String(session.type),
    companyName: session.company?.name ?? null,
    roleTitle: session.role?.title ?? null,
    dateStr: DAY.format(session.completedAt ?? session.startedAt),
    durationLabel: minutesLabel(session.secondsSpent),
    questionsAnswered: answered,
    questionsTotal: session.answers.length,
    marked: isMarked
      ? {
          overallScore: session.report!.overallScore,
          ratingBand: session.report!.ratingBand ?? ratingBand(session.report!.overallScore),
          dimensions,
          strengths: session.report!.strengths,
          weaknesses: session.report!.weaknesses,
          improvementPlan: Array.isArray(session.report!.improvementPlan)
            ? (session.report!.improvementPlan as unknown[]).filter((x): x is string => typeof x === "string")
            : [],
          summary: session.report!.summary ?? "",
        }
      : null,
    transcript: session.answers.map((a) => ({
      order: a.order,
      question: a.questionText,
      answer: a.answerText ?? "",
      score: marks.get(a.order)?.score ?? null,
      comment: marks.get(a.order)?.comment ?? null,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* CSV                                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Quotes a CSV field.
 *
 * The leading apostrophe on =, +, - and @ is deliberate: without it Excel and
 * Sheets treat the cell as a formula, which is how a spreadsheet export turns
 * into code execution on someone else's machine. Topic names come from the
 * question bank, so they are not ours to trust blindly.
 */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvRows(rows: unknown[][]) {
  // CRLF and a BOM, because Excel on Windows mis-reads UTF-8 without them.
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export async function attemptsCsv(userId: string) {
  const rows = await db.testAttempt.findMany({
    where: { userId, status: { in: ["SUBMITTED", "EXPIRED"] } },
    orderBy: { startedAt: "desc" },
    select: {
      startedAt: true,
      submittedAt: true,
      expiresAt: true,
      status: true,
      difficulty: true,
      sections: true,
      totalQuestions: true,
      correctAnswers: true,
      accuracy: true,
      score: true,
      rawMarks: true,
      maxMarks: true,
      negativeMarking: true,
      secondsSpent: true,
      weakTopics: true,
      category: { select: { name: true } },
      company: { select: { name: true } },
    },
  });

  const header = [
    "Started", "Submitted", "Status", "Category", "Sections", "Difficulty", "Company",
    "Questions", "Correct", "Accuracy %", "Score %", "Marks", "Max marks",
    "Negative marking", "Minutes", "Auto-submitted", "Weak topics",
  ];

  const body = rows.map((r) => [
    r.startedAt.toISOString(),
    r.submittedAt?.toISOString() ?? "",
    r.status,
    r.category.name,
    asSections(r.sections).map((x) => SECTION_LABELS[x] ?? x).join("; "),
    r.difficulty,
    r.company?.name ?? "",
    r.totalQuestions,
    r.correctAnswers,
    Math.round(r.accuracy),
    Math.round(r.score),
    r.rawMarks.toFixed(2),
    r.maxMarks,
    r.negativeMarking ? "Yes" : "No",
    Math.round(r.secondsSpent / 60),
    wasAutoSubmitted(r) ? "Yes" : "No",
    r.weakTopics.join("; "),
  ]);

  return csvRows([header, ...body]);
}

export async function bookmarksCsv(userId: string) {
  const rows = await db.testQuestionBookmark.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      createdAt: true,
      note: true,
      question: {
        select: {
          text: true, optionA: true, optionB: true, optionC: true, optionD: true,
          correctOption: true, explanation: true, section: true, topic: true, difficulty: true,
        },
      },
    },
  });

  const header = [
    "Saved", "Section", "Topic", "Difficulty", "Question",
    "A", "B", "C", "D", "Answer", "Explanation", "My note",
  ];
  const body = rows.map((r) => [
    r.createdAt.toISOString(),
    SECTION_LABELS[r.question.section] ?? r.question.section,
    r.question.topic ?? "",
    r.question.difficulty,
    r.question.text,
    r.question.optionA, r.question.optionB, r.question.optionC, r.question.optionD,
    r.question.correctOption,
    r.question.explanation ?? "",
    r.note ?? "",
  ]);

  return csvRows([header, ...body]);
}
