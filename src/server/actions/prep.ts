"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { rateLimit } from "@/lib/security";
import { requireUser } from "@/lib/session";
import { isResumeMime, compareWithJd, confirmParsed, deleteResume, saveResume, setAiConsent } from "@/server/prep/resume";
import {
  abandonInterview,
  answerTurn,
  buildReport,
  deleteInterview,
  finishInterview,
  startInterview,
} from "@/server/prep/interviews";
import { saveProgress, startTest, submitTest } from "@/server/prep/tests";
import { getPack, reportQuestion, toggleBookmark } from "@/server/prep/practice";
import { weakTopics } from "@/server/prep/insights";
import { reportPdfData } from "@/server/prep/exports";
import { sendEmail } from "@/lib/email";
import { interviewReportTemplate } from "@/lib/email-templates";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

/* -------------------------------------------------------------------------- */
/* Written tests                                                                */
/* -------------------------------------------------------------------------- */

const SECTIONS = ["QUANTITATIVE", "LOGICAL", "VERBAL", "DATA_INTERPRETATION", "TECHNICAL", "HR", "GENERAL"] as const;
const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;

const startTestSchema = z.object({
  categorySlug: z.string().trim().min(1).max(40),
  sections: z.array(z.enum(SECTIONS)).min(1, "Pick at least one section").max(7),
  /** Empty means a mixed paper across all three levels. */
  difficulties: z.array(z.enum(DIFFICULTIES)).max(3),
  questionCount: z.number().int().min(5).max(50),
  durationMinutes: z.number().int().min(5).max(180),
  negativeMarking: z.boolean().optional(),
  companyId: z.string().max(40).optional().nullable(),
  roleId: z.string().max(40).optional().nullable(),
});

export async function beginTest(input: z.infer<typeof startTestSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = startTestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (!(await rateLimit("prep-test", user.id, 30, 60 * 60))) {
    return { ok: false, error: "That's a lot of tests in one hour. Take a break and come back shortly." };
  }

  const result = await startTest(user.id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  redirect(`/interview/tests/${result.attemptId}`);
}

const stateSchema = z.object({
  answers: z.record(z.string().max(40), z.enum(["A", "B", "C", "D"])),
  markedForReview: z.array(z.string().max(40)).max(50),
  timeSpent: z.record(z.string().max(40), z.number().min(0).max(100_000)),
  currentIndex: z.number().int().min(0).max(100),
});

export async function saveTestProgress(attemptId: string, state: z.infer<typeof stateSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = stateSchema.safeParse(state);
  if (!parsed.success) return { ok: false, error: "Could not save your progress." };

  const result = await saveProgress(user.id, attemptId, parsed.data);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

export async function finishTest(attemptId: string, state: z.infer<typeof stateSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = stateSchema.safeParse(state);

  const result = await submitTest(user.id, attemptId, { state: parsed.success ? parsed.data : undefined });
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/tests");
  redirect(`/interview/tests/${attemptId}/review`);
}

/* -------------------------------------------------------------------------- */
/* Mock interviews                                                              */
/* -------------------------------------------------------------------------- */

const startInterviewSchema = z.object({
  type: z.enum(["TECHNICAL", "HR", "MANAGERIAL", "MIXED"]),
  companyId: z.string().max(40).optional().nullable(),
  customCompany: z.string().trim().max(80).optional().nullable(),
  roleId: z.string().max(40).optional().nullable(),
  customRole: z.string().trim().max(80).optional().nullable(),
  resumeId: z.string().max(40).optional().nullable(),
  experience: z.enum(["FRESHER", "JUNIOR", "MID", "SENIOR"]),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  questionCount: z.number().int().min(3).max(12),
  durationMinutes: z.number().int().min(5).max(90),
});

export async function beginInterview(input: z.infer<typeof startInterviewSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = startInterviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (!(await rateLimit("prep-interview", user.id, 15, 60 * 60))) {
    return { ok: false, error: "You've started a lot of interviews this hour. Try again later." };
  }

  const result = await startInterview(user.id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  redirect(`/interview/mock/${result.sessionId}`);
}

export async function submitAnswer(
  sessionId: string,
  answer: string,
  secondsSpent: number,
): Promise<ActionResult & { done?: boolean; question?: string; turn?: number }> {
  const user = await requireUser();
  if (answer.length > 20_000) return { ok: false, error: "That answer is too long." };

  const result = await answerTurn(user.id, sessionId, answer, secondsSpent);
  if (!result.ok) return { ok: false, error: result.error };
  if (result.done) {
    revalidatePath(`/interview/mock/${sessionId}`);
    return { ok: true, done: true };
  }
  return { ok: true, done: false, question: result.question.text, turn: result.turn };
}

export async function endInterview(sessionId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await finishInterview(user.id, sessionId);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath(`/interview/mock/${sessionId}`);
  redirect(`/interview/mock/${sessionId}/report`);
}

export async function quitInterview(sessionId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await abandonInterview(user.id, sessionId);
  if (!result.ok) return { ok: false, error: "That interview no longer exists." };
  revalidatePath("/interview");
  redirect("/interview");
}

/** Asks for a real report after one was written without AI. */
export async function regenerateReport(sessionId: string): Promise<ActionResult> {
  const user = await requireUser();
  const own = await requireOwnSession(user.id, sessionId);
  if (!own) return { ok: false, error: "That interview no longer exists." };
  if (!(await rateLimit("prep-report", user.id, 10, 60 * 60))) {
    return { ok: false, error: "Try again in a little while." };
  }

  const result = await buildReport(sessionId);
  revalidatePath(`/interview/mock/${sessionId}/report`);
  return result.scored
    ? { ok: true, message: "Your report has been marked." }
    : { ok: false, error: "The AI reviewer is still unavailable. Your answers are safe — try again later." };
}

export async function removeInterview(sessionId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await deleteInterview(user.id, sessionId);
  if (!result.ok) return { ok: false, error: "That interview no longer exists." };
  revalidatePath("/interview");
  return { ok: true, message: "Interview deleted." };
}

async function requireOwnSession(userId: string, sessionId: string) {
  const { db } = await import("@/lib/db");
  return db.interviewSession.findFirst({ where: { id: sessionId, userId }, select: { id: true } });
}

/* -------------------------------------------------------------------------- */
/* CV review                                                                    */
/* -------------------------------------------------------------------------- */

const uploadSchema = z.object({
  fileKey: z.string().trim().min(1).max(300),
  originalFilename: z.string().trim().min(1).max(200),
  mime: z.string().trim().max(120),
  fileSizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
  aiConsent: z.boolean(),
  replaceId: z.string().max(40).optional().nullable(),
});

export async function completeResumeUpload(input: z.infer<typeof uploadSchema>): Promise<ActionResult & { resumeId?: string }> {
  const user = await requireUser();
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (!isResumeMime(parsed.data.mime)) return { ok: false, error: "Upload a PDF or a Word (.docx) file." };

  // The key is minted by /api/uploads under the student's own id. Re-checking it
  // here stops a crafted request from pointing the parser at someone else's file.
  if (!parsed.data.fileKey.startsWith(`resume/${user.id}/`)) {
    return { ok: false, error: "That upload doesn't belong to your account." };
  }
  if (!(await rateLimit("prep-resume", user.id, 12, 60 * 60))) {
    return { ok: false, error: "You've uploaded a few CVs this hour. Try again later." };
  }

  const result = await saveResume(user.id, { ...parsed.data, mime: parsed.data.mime });
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/cv");
  return { ok: true, resumeId: result.resumeId };
}

const editsSchema = z.object({
  fullName: z.string().trim().max(120).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  location: z.string().trim().max(80).nullable().optional(),
  professionalSummary: z.string().trim().max(1000).nullable().optional(),
  collegeUniversity: z.string().trim().max(160).nullable().optional(),
  degree: z.string().trim().max(120).nullable().optional(),
  graduationYear: z.string().trim().max(8).nullable().optional(),
  technicalSkills: z.array(z.string().trim().max(60)).max(80).optional(),
});

export async function saveResumeEdits(resumeId: string, edits: z.infer<typeof editsSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = editsSchema.safeParse(edits);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const result = await confirmParsed(user.id, resumeId, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/cv");
  return { ok: true, message: "Saved." };
}

export async function compareResumeToJd(resumeId: string, jobDescription: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await compareWithJd(user.id, resumeId, jobDescription.slice(0, 20_000));
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/cv");
  return { ok: true };
}

export async function updateResumeConsent(resumeId: string, consent: boolean): Promise<ActionResult> {
  const user = await requireUser();
  const result = await setAiConsent(user.id, resumeId, consent);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/cv");
  return {
    ok: true,
    message: consent ? "Your CV can now be used in mock interviews." : "Your CV is no longer used by the AI, and its index has been deleted.",
  };
}

export async function removeResume(resumeId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await deleteResume(user.id, resumeId);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/interview/cv");
  return { ok: true, message: "CV deleted." };
}

/* -------------------------------------------------------------------------- */
/* Bookmarks, reports and revision drills                                       */
/* -------------------------------------------------------------------------- */

export async function toggleQuestionBookmark(questionId: string): Promise<ActionResult & { bookmarked?: boolean }> {
  const user = await requireUser();
  if (!questionId || questionId.length > 40) return { ok: false, error: "Unknown question." };
  if (!(await rateLimit("prep-bookmark", user.id, 120, 60 * 60))) {
    return { ok: false, error: "Too many changes at once. Give it a minute." };
  }

  const result = await toggleBookmark(user.id, questionId);
  if (result.error) return { ok: false, error: result.error };
  revalidatePath("/interview/bookmarks");
  return { ok: true, bookmarked: result.bookmarked };
}

const reportSchema = z.object({
  questionId: z.string().trim().min(1).max(40),
  reason: z.enum(["WRONG_ANSWER", "UNCLEAR", "TYPO", "DUPLICATE", "OFF_TOPIC", "OTHER"]),
  note: z.string().trim().max(500).optional(),
});

export async function reportBadQuestion(input: z.infer<typeof reportSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  // Low ceiling on purpose: a report is a considered act, not a reflex.
  if (!(await rateLimit("prep-report-question", user.id, 20, 60 * 60))) {
    return { ok: false, error: "You've reported a lot of questions this hour. We're looking at them." };
  }

  const result = await reportQuestion(user.id, parsed.data.questionId, parsed.data.reason, parsed.data.note);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, message: "Thanks — an admin will look at this question." };
}

const drillSchema = z.object({
  kind: z.enum(["weak", "bookmarked", "mistakes"]),
  questionCount: z.number().int().min(5).max(50).default(15),
  durationMinutes: z.number().int().min(5).max(180).default(15),
});

/**
 * Builds a revision paper from the student's own history.
 *
 * Difficulty is left open and sections are not filtered: the point is to drill
 * what they got wrong, wherever it came from.
 */
export async function startDrill(input: z.infer<typeof drillSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = drillSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  if (!(await rateLimit("prep-test", user.id, 30, 60 * 60))) {
    return { ok: false, error: "That's a lot of tests in one hour. Take a break and come back shortly." };
  }

  const topics =
    parsed.data.kind === "weak" ? (await weakTopics(user.id)).map((t) => t.topic) : undefined;
  if (parsed.data.kind === "weak" && (!topics || topics.length === 0)) {
    return { ok: false, error: "Sit a couple more papers first — we need a few answers before we can spot a pattern." };
  }

  const result = await startTest(user.id, {
    categorySlug: "aptitude",
    sections: [],
    difficulties: [],
    questionCount: parsed.data.questionCount,
    durationMinutes: parsed.data.durationMinutes,
    negativeMarking: false,
    topics,
    onlyBookmarked: parsed.data.kind === "bookmarked",
    onlyIncorrect: parsed.data.kind === "mistakes",
  });
  if (!result.ok) return { ok: false, error: result.error };
  redirect(`/interview/tests/${result.attemptId}`);
}

/** Starts the paper a prep pack describes, so the student picks nothing. */
export async function startPackTest(slug: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!slug || slug.length > 60) return { ok: false, error: "Unknown pack." };
  if (!(await rateLimit("prep-test", user.id, 30, 60 * 60))) {
    return { ok: false, error: "That's a lot of tests in one hour. Take a break and come back shortly." };
  }

  const pack = await getPack(slug);
  if (!pack) return { ok: false, error: "That pack is no longer available." };

  const result = await startTest(user.id, {
    categorySlug: pack.categorySlug,
    sections: pack.sections,
    difficulties: pack.difficulties,
    questionCount: pack.questionCount,
    durationMinutes: pack.durationMinutes,
    negativeMarking: pack.negativeMarking,
    companyId: pack.companyId,
    topics: pack.topics.length ? pack.topics : undefined,
  });
  if (!result.ok) return { ok: false, error: result.error };
  redirect(`/interview/tests/${result.attemptId}`);
}

/* -------------------------------------------------------------------------- */
/* Sending the report                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Emails the report to the address on the account, and nowhere else.
 *
 * There is no "send to" field on purpose: a free-text recipient on an
 * authenticated endpoint is a spam relay with extra steps.
 */
export async function emailMyReport(sessionId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!sessionId || sessionId.length > 40) return { ok: false, error: "Unknown round." };
  if (!(await rateLimit("prep-email-report", user.id, 5, 60 * 60))) {
    return { ok: false, error: "You've sent this a few times already. Try again in an hour." };
  }

  const data = await reportPdfData(user.id, sessionId);
  if (!data) return { ok: false, error: "We couldn't find that round." };

  const sent = await sendEmail(
    user.email,
    interviewReportTemplate({
      name: user.name || user.email,
      interviewType: data.interviewType,
      company: data.companyName,
      role: data.roleTitle,
      sessionId,
      marked: Boolean(data.marked),
      overallScore: data.marked?.overallScore ?? 0,
      ratingBand: data.marked?.ratingBand ?? "",
      summary: data.marked?.summary ?? "",
      nextSteps: data.marked?.improvementPlan.slice(0, 3) ?? [],
    }),
  );

  if (!sent.ok) return { ok: false, error: "We couldn't send that email just now. Try again shortly." };
  return { ok: true, message: `Sent to ${user.email}.` };
}
