import "server-only";
import { z } from "zod";
import type {
  InterviewStage,
  InterviewType,
  PrepDifficulty,
  PrepExperience,
} from "@/generated/prisma/enums";
import { aiEnabled } from "@/lib/ai";
import { db } from "@/lib/db";
import { arr, askStructured, bool, getAiConfig, num, obj, rubricWeights, str } from "@/server/prep/ai";
import { SECURITY_PREAMBLE, wrapUntrusted } from "@/server/prep/prompts";
import { MIN_RELEVANCE, retrieve } from "@/server/prep/rag";

/**
 * AI mock interviews.
 *
 * The AI writes the questions and marks the answers, but it is never the only
 * thing standing between a student and a usable round:
 *   - a question falls back to the curated bank, then to a fixed list;
 *   - a report falls back to a plainly-labelled unscored summary rather than a
 *     made-up number.
 *
 * That second point is a deliberate departure from the module as written. Its
 * fallback scored answers by word count and could award 88/100 for length
 * alone. A student acting on that score is worse off than one told honestly
 * that the round could not be marked.
 */

const MAX_QUESTIONS = 12;
const MIN_QUESTIONS = 3;
const MAX_MINUTES = 90;
const MIN_MINUTES = 5;
/** Answers longer than this are truncated before the model sees them. */
const ANSWER_BUDGET = 2500;

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  TECHNICAL: "Technical",
  HR: "HR and behavioural",
  MANAGERIAL: "Managerial",
  MIXED: "Mixed round",
};

export const STAGE_LABELS: Record<InterviewStage, string> = {
  WARM_UP: "Warm-up",
  CORE: "Core question",
  DEEP_DIVE: "Follow-up",
  WRAP_UP: "Closing",
};

export function isBehavioural(type: InterviewType) {
  return type === "HR" || type === "MANAGERIAL";
}

/** Warm-up first, closing last, and follow-ups alternating with fresh questions. */
export function stageForTurn(turn: number, maxQuestions: number): InterviewStage {
  if (turn <= 1) return "WARM_UP";
  if (turn >= maxQuestions) return "WRAP_UP";
  return turn % 2 === 1 ? "DEEP_DIVE" : "CORE";
}

/** One row of the report's per-question table. Stored as JSON on the report. */
export type QuestionMark = {
  order: number;
  question: string;
  /** Out of 10. Null when the round was not marked. */
  score: number | null;
  comment: string;
  whatToImprove: string;
  strongAnswerCovers: string;
};

export function ratingBand(score: number) {
  if (score >= 85) return "Strong";
  if (score >= 70) return "Good";
  if (score >= 55) return "Developing";
  return "Needs work";
}

/* -------------------------------------------------------------------------- */
/* Asking the next question                                                     */
/* -------------------------------------------------------------------------- */

const questionReply = z.object({
  question: z.string().trim().min(10).max(600),
  isFollowUp: z.boolean().default(false),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
});

const questionSchema = obj(
  {
    question: str("One interview question, asked directly to the candidate."),
    isFollowUp: bool(),
    difficulty: str("EASY, MEDIUM or HARD"),
  },
  ["question", "isFollowUp", "difficulty"],
);

/** Used when both the AI and the curated bank come up empty. */
const LAST_RESORT: Record<"behavioural" | "technical", string[]> = {
  behavioural: [
    "Tell me about yourself, and what draws you to this kind of work.",
    "Describe a disagreement you had with a teammate and how it was resolved.",
    "Tell me about a time you owned a difficult problem under a deadline.",
    "How do you decide what to do first when several people need something urgently?",
    "Where would you like your career to be in two or three years?",
  ],
  technical: [
    "Walk me through the project you are most proud of, and the decisions behind it.",
    "Describe a bug that took you a long time to find. How did you narrow it down?",
    "How would you design a schema or an API so it still works at ten times the load?",
    "When would you reach for caching, an index, or a queue — and what does each cost you?",
    "How do you satisfy yourself that something you built actually works?",
  ],
};

type QuestionContext = {
  sessionId: string;
  userId: string;
  type: InterviewType;
  companyName: string;
  companyStyle: string | null;
  roleTitle: string;
  experience: PrepExperience;
  difficulty: PrepDifficulty;
  maxQuestions: number;
  turn: number;
  resumeId: string | null;
  lastAnswer: string | null;
  askedSoFar: string[];
};

type NextQuestion = {
  text: string;
  stage: InterviewStage;
  isFollowUp: boolean;
  difficulty: PrepDifficulty;
  contextNote: string | null;
  chunkIds: string[];
  source: "ai" | "bank" | "fallback";
};

async function nextQuestion(context: QuestionContext): Promise<NextQuestion> {
  const stage = stageForTurn(context.turn, context.maxQuestions);

  // Ground the question in the role, the company and what they just said.
  const query =
    [context.roleTitle, context.companyName, INTERVIEW_TYPE_LABELS[context.type], context.lastAnswer?.slice(0, 300)]
      .filter(Boolean)
      .join(" ") || `${INTERVIEW_TYPE_LABELS[context.type]} interview questions`;

  // Background costs input tokens on every single turn — eight times a round —
  // so only fetch it where it changes the question. An HR round asks about what
  // the candidate did, not about what our knowledge base knows, and grounding a
  // behavioural question in technical notes makes it worse, not better.
  const wantsContext = !isBehavioural(context.type);
  const chunks = wantsContext
    ? await retrieve({
        query,
        userId: context.userId,
        sessionId: context.sessionId,
        resumeId: context.resumeId,
        topK: 3,
        // Deliberately the shared default: see MIN_RELEVANCE in rag.ts.
        minScore: MIN_RELEVANCE,
      })
    : [];

  const contextNote = chunks.length
    ? chunks.slice(0, 3).map((c) => `${c.documentType}/${c.topic ?? "general"} (${c.score})`).join(", ")
    : null;
  const chunkIds = chunks.map((c) => c.chunkId);

  if (aiEnabled) {
    const system = [
      SECURITY_PREAMBLE,
      `You are an experienced ${INTERVIEW_TYPE_LABELS[context.type].toLowerCase()} interviewer` +
        (context.companyName ? ` at ${context.companyName}` : "") +
        (context.roleTitle ? `, hiring a ${context.roleTitle}` : "") +
        `. The candidate is at ${context.experience.toLowerCase()} level and you are pitching at ${context.difficulty.toLowerCase()} difficulty.`,
      context.companyStyle ? `How this company interviews: ${context.companyStyle}` : "",
      `This is question ${context.turn} of ${context.maxQuestions}, in the ${STAGE_LABELS[stage].toLowerCase()} stage.`,
      stage === "DEEP_DIVE"
        ? "Follow up on something specific the candidate just said. Probe one claim; do not change subject."
        : stage === "WRAP_UP"
          ? "Ask a closing question that gives the candidate a chance to add anything important."
          : "Ask a fresh question that does not repeat anything already asked.",
      "Ask exactly one question. Write it as you would say it aloud: no preamble, no numbering, no commentary.",
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = [
      context.askedSoFar.length
        ? `Already asked:\n${context.askedSoFar.map((q, i) => `${i + 1}. ${q}`).join("\n")}`
        : "Nothing has been asked yet — this is the opening question.",
      context.lastAnswer
        ? `The candidate's latest answer:\n${wrapUntrusted("untrusted_answer", context.lastAnswer, ANSWER_BUDGET)}`
        : "",
      chunks.length
        ? `Background you may draw on:\n${wrapUntrusted("untrusted_context", chunks.map((c, i) => `[${i + 1}] ${c.text}`).join("\n\n"), 2000)}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const reply = await askStructured({
      system,
      prompt,
      responseSchema: questionSchema,
      validate: questionReply,
      temperature: 0.5,
      maxOutputTokens: 400,
    });

    if (reply && !context.askedSoFar.includes(reply.data.question)) {
      return {
        text: reply.data.question,
        stage,
        isFollowUp: reply.data.isFollowUp || stage === "DEEP_DIVE",
        difficulty: reply.data.difficulty,
        contextNote,
        chunkIds,
        source: "ai",
      };
    }
  }

  // Curated bank, filtered to what has not been asked in this round.
  const bank = await db.interviewQuestion.findMany({
    where: {
      isActive: true,
      type: context.type === "MIXED" ? undefined : context.type,
      text: context.askedSoFar.length ? { notIn: context.askedSoFar } : undefined,
    },
    orderBy: { createdAt: "asc" },
    take: 40,
  });

  if (bank.length > 0) {
    // Prefer the asked difficulty, then anything left.
    const atDifficulty = bank.filter((q) => q.difficulty === context.difficulty);
    const pool = atDifficulty.length ? atDifficulty : bank;
    const picked = pool[(context.turn - 1) % pool.length];
    return {
      text: picked.text,
      stage,
      isFollowUp: false,
      difficulty: picked.difficulty,
      contextNote,
      chunkIds,
      source: "bank",
    };
  }

  const pool = LAST_RESORT[isBehavioural(context.type) ? "behavioural" : "technical"];
  const unused = pool.find((q) => !context.askedSoFar.includes(q));
  return {
    text: unused ?? pool[(context.turn - 1) % pool.length],
    stage,
    isFollowUp: false,
    difficulty: context.difficulty,
    contextNote,
    chunkIds,
    source: "fallback",
  };
}

/* -------------------------------------------------------------------------- */
/* Running a round                                                              */
/* -------------------------------------------------------------------------- */

export type StartInterviewInput = {
  type: InterviewType;
  companyId?: string | null;
  customCompany?: string | null;
  roleId?: string | null;
  customRole?: string | null;
  resumeId?: string | null;
  experience: PrepExperience;
  difficulty: PrepDifficulty;
  questionCount?: number;
  durationMinutes?: number;
  isInteractive?: boolean;
};

export async function startInterview(userId: string, input: StartInterviewInput) {
  const open = await db.interviewSession.findFirst({
    where: { userId, status: "IN_PROGRESS", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (open) return { ok: false as const, error: "You have an interview in progress.", sessionId: open.id };

  const config = await getAiConfig();
  const maxQuestions = clamp(input.questionCount ?? config.maxQuestions, MIN_QUESTIONS, MAX_QUESTIONS);
  const minutes = clamp(input.durationMinutes ?? config.sessionDurationMinutes, MIN_MINUTES, MAX_MINUTES);

  const [company, role, resume] = await Promise.all([
    input.companyId ? db.interviewCompany.findUnique({ where: { id: input.companyId } }) : null,
    input.roleId ? db.interviewRole.findUnique({ where: { id: input.roleId } }) : null,
    // A CV may only be used if the student consented to AI reading it.
    input.resumeId
      ? db.resumeUpload.findFirst({ where: { id: input.resumeId, userId, aiConsent: true }, select: { id: true } })
      : null,
  ]);

  const now = new Date();
  const session = await db.interviewSession.create({
    data: {
      userId,
      type: input.type,
      status: "IN_PROGRESS",
      companyId: company?.id ?? null,
      customCompany: input.customCompany?.trim() || null,
      roleId: role?.id ?? null,
      customRole: input.customRole?.trim() || null,
      resumeId: resume?.id ?? null,
      experience: input.experience,
      difficulty: input.difficulty,
      maxQuestions,
      durationMinutes: minutes,
      stage: "WARM_UP",
      isInteractive: input.isInteractive !== false,
      startedAt: now,
      expiresAt: new Date(now.getTime() + minutes * 60_000),
    },
  });

  // Remember the setup, so the form is pre-filled next time.
  await db.interviewPreference.upsert({
    where: { userId },
    update: {
      interviewType: input.type,
      companyId: company?.id ?? null,
      customCompany: input.customCompany?.trim() || null,
      roleId: role?.id ?? null,
      customRole: input.customRole?.trim() || null,
      experience: input.experience,
      difficulty: input.difficulty,
      questionCount: maxQuestions,
      durationMinutes: minutes,
    },
    create: {
      userId,
      interviewType: input.type,
      companyId: company?.id ?? null,
      customCompany: input.customCompany?.trim() || null,
      roleId: role?.id ?? null,
      customRole: input.customRole?.trim() || null,
      experience: input.experience,
      difficulty: input.difficulty,
      questionCount: maxQuestions,
      durationMinutes: minutes,
    },
  });

  const first = await nextQuestion({
    sessionId: session.id,
    userId,
    type: input.type,
    companyName: company?.name ?? input.customCompany?.trim() ?? "",
    companyStyle: company?.interviewStyle ?? null,
    roleTitle: role?.title ?? input.customRole?.trim() ?? "",
    experience: input.experience,
    difficulty: input.difficulty,
    maxQuestions,
    turn: 1,
    resumeId: resume?.id ?? null,
    lastAnswer: null,
    askedSoFar: [],
  });

  await recordQuestion(session.id, 1, first);
  return { ok: true as const, sessionId: session.id, question: first };
}

/** Writes a question as both a transcript turn and an unanswered answer row. */
async function recordQuestion(sessionId: string, order: number, question: NextQuestion) {
  await db.$transaction([
    db.interviewAnswer.create({
      data: {
        sessionId,
        order,
        questionText: question.text,
        stage: question.stage,
        isFollowUp: question.isFollowUp,
        difficulty: question.difficulty,
        contextNote: question.contextNote,
      },
    }),
    db.interviewMessage.create({
      data: {
        sessionId,
        role: "INTERVIEWER",
        content: question.text,
        stage: question.stage,
        isFollowUp: question.isFollowUp,
        chunkIds: question.chunkIds,
      },
    }),
    db.interviewSession.update({ where: { id: sessionId }, data: { stage: question.stage } }),
  ]);
}

export type TurnResult =
  | { ok: true; done: false; question: NextQuestion; turn: number }
  | { ok: true; done: true; sessionId: string }
  | { ok: false; error: string };

/**
 * Records an answer and asks the next question, or ends the round when the
 * last question has been answered or the clock has run out.
 */
export async function answerTurn(
  userId: string,
  sessionId: string,
  answerText: string,
  secondsSpent = 0,
): Promise<TurnResult> {
  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: {
      company: { select: { name: true, interviewStyle: true } },
      role: { select: { title: true } },
      answers: { orderBy: { order: "asc" } },
    },
  });
  if (!session) return { ok: false, error: "That interview no longer exists." };
  if (session.status !== "IN_PROGRESS") return { ok: false, error: "This interview has already finished." };

  const current = session.answers.findLast((a) => a.answerText === null);
  if (!current) return { ok: false, error: "There is no question waiting for an answer." };

  const answer = answerText.trim();
  await db.$transaction([
    db.interviewAnswer.update({
      where: { id: current.id },
      data: { answerText: answer, secondsSpent: Math.max(0, Math.round(secondsSpent)) },
    }),
    db.interviewMessage.create({
      data: { sessionId: session.id, role: "CANDIDATE", content: answer || "(no answer)", stage: current.stage },
    }),
  ]);

  const answered = session.answers.filter((a) => a.answerText !== null).length + 1;
  const outOfTime = session.expiresAt !== null && Date.now() > session.expiresAt.getTime();

  if (answered >= session.maxQuestions || outOfTime || !session.isInteractive) {
    await finishInterview(userId, session.id, { partial: outOfTime && answered < session.maxQuestions });
    return { ok: true, done: true, sessionId: session.id };
  }

  const question = await nextQuestion({
    sessionId: session.id,
    userId,
    type: session.type,
    companyName: session.company?.name ?? session.customCompany ?? "",
    companyStyle: session.company?.interviewStyle ?? null,
    roleTitle: session.role?.title ?? session.customRole ?? "",
    experience: session.experience,
    difficulty: session.difficulty,
    maxQuestions: session.maxQuestions,
    turn: answered + 1,
    resumeId: session.resumeId,
    lastAnswer: answer || null,
    askedSoFar: session.answers.map((a) => a.questionText),
  });

  await recordQuestion(session.id, answered + 1, question);
  return { ok: true, done: false, question, turn: answered + 1 };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/* -------------------------------------------------------------------------- */
/* Marking the round                                                            */
/* -------------------------------------------------------------------------- */

const evaluationReply = z.object({
  dimensionScores: z.record(z.string(), z.number().min(0).max(100)),
  communication: z.number().min(0).max(100),
  technical: z.number().min(0).max(100),
  confidence: z.number().min(0).max(100),
  strengths: z.array(z.string().trim().min(1)).max(6).default([]),
  weaknesses: z.array(z.string().trim().min(1)).max(6).default([]),
  questionBreakdown: z
    .array(
      z.object({
        order: z.number().int().min(1),
        score: z.number().min(0).max(10),
        comment: z.string().default(""),
        whatToImprove: z.string().default(""),
        strongAnswerCovers: z.string().default(""),
      }),
    )
    .default([]),
  improvementPlan: z.array(z.string().trim().min(1)).max(8).default([]),
  recommendedTopics: z.array(z.string().trim().min(1)).max(8).default([]),
  summary: z.string().trim().default(""),
});

/**
 * Built per round rather than declared once, because the rubric's dimensions are
 * configurable and differ between technical and behavioural rounds.
 *
 * This matters: Gemini fills declared properties only. `dimensionScores` used to
 * be `obj({})` — an open map with nothing in it — so the model had no keys to
 * populate and always returned `{}`, which silently emptied the rubric and left
 * the weighting in `rubricWeights` doing nothing.
 */
const buildEvaluationSchema = (dimensions: string[]) =>
  obj(
  {
    dimensionScores: obj(
      Object.fromEntries(dimensions.map((d) => [d, num("0-100")])),
      dimensions,
    ),
    communication: num("0-100"),
    technical: num("0-100"),
    confidence: num("0-100"),
    strengths: arr(str()),
    weaknesses: arr(str()),
    questionBreakdown: arr(
      obj({
        order: num("Which question this is, counting from 1."),
        score: num("0-10"),
        comment: str("What the answer actually showed, citing it."),
        whatToImprove: str(),
        strongAnswerCovers: str("What a strong answer would have covered."),
      }),
    ),
    improvementPlan: arr(str()),
    recommendedTopics: arr(str()),
    summary: str(),
  },
  // recommendedTopics is required too: it drives the "what to study next"
  // links on the report, and an optional field is one the model skips.
  [
    "communication",
    "technical",
    "confidence",
    "summary",
    "dimensionScores",
    "recommendedTopics",
    "improvementPlan",
    "questionBreakdown",
    "strengths",
    "weaknesses",
  ],
);

/**
 * Ends a round and writes its report. Finishing twice is a no-op.
 *
 * `partial` marks a round that ran out of time or was abandoned: the report is
 * still written, because a student who answered three of five questions should
 * see feedback on those three, but it is labelled so the score is not compared
 * with a complete round.
 */
export async function finishInterview(userId: string, sessionId: string, options: { partial?: boolean } = {}) {
  const session = await db.interviewSession.findFirst({ where: { id: sessionId, userId }, select: { id: true, status: true } });
  if (!session) return { ok: false as const, error: "That interview no longer exists." };
  if (session.status !== "IN_PROGRESS") return { ok: true as const, sessionId, alreadyFinished: true };

  await buildReport(sessionId, Boolean(options.partial));
  return { ok: true as const, sessionId };
}

/** Marks the round as abandoned without writing a report. */
export async function abandonInterview(userId: string, sessionId: string) {
  const { count } = await db.interviewSession.updateMany({
    where: { id: sessionId, userId, status: "IN_PROGRESS" },
    data: { status: "ABANDONED", completedAt: new Date() },
  });
  return { ok: count > 0 };
}

/**
 * Scores the transcript and writes the report. Safe to call again on a finished
 * round, which is how an unscored report gets a real score once AI is back.
 */
export async function buildReport(sessionId: string, partial = false) {
  const session = await db.interviewSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      company: { select: { name: true } },
      role: { select: { title: true } },
      answers: { orderBy: { order: "asc" } },
    },
  });

  const config = await getAiConfig();
  const behavioural = isBehavioural(session.type);
  const weights = rubricWeights(config, behavioural);
  const answered = session.answers.filter((a) => (a.answerText ?? "").trim().length > 0);

  const graded = answered.length > 0 ? await gradeWithAi(session, behavioural, weights) : null;
  const scored = graded !== null;

  const resourceIds = scored ? await matchResources(graded.recommendedTopics) : [];

  const previous = await db.interviewSession.findFirst({
    where: { userId: session.userId, id: { not: session.id }, status: "COMPLETED", overallScore: { gt: 0 } },
    orderBy: { completedAt: "desc" },
    select: { overallScore: true },
  });

  const overall = scored ? graded.overall : 0;
  const previousScore = previous?.overallScore ?? null;

  const report = {
    rubricVersion: config.rubricVersion,
    overallScore: overall,
    ratingBand: scored ? ratingBand(overall) : "Not scored",
    dimensionScores: scored ? graded.dimensionScores : {},
    strengths: scored ? graded.strengths : [],
    weaknesses: scored ? graded.weaknesses : [],
    questionBreakdown: scored ? graded.breakdown : unscoredBreakdown(session.answers),
    improvementPlan: scored ? graded.improvementPlan : [],
    recommendedTopics: scored ? graded.recommendedTopics : [],
    resourceIds,
    summary: scored ? graded.summary : unscoredSummary(answered.length, session.answers.length),
    previousScore: scored ? previousScore : null,
    scoreDelta: scored && previousScore !== null ? Number((overall - previousScore).toFixed(2)) : null,
    isPartial: partial || !scored,
  };

  // As with written tests, the round's length is measured by our clock rather
  // than by a browser counter that a reload would reset.
  const completedAt = new Date();
  const secondsSpent = Math.min(
    session.durationMinutes * 60,
    Math.max(0, Math.round((completedAt.getTime() - session.startedAt.getTime()) / 1000)),
  );

  await db.$transaction([
    db.interviewSession.update({
      where: { id: session.id },
      data: {
        status: "COMPLETED",
        completedAt,
        secondsSpent,
        stage: "WRAP_UP",
        overallScore: overall,
        communication: scored ? graded.communication : 0,
        technical: scored ? graded.technical : 0,
        confidence: scored ? graded.confidence : 0,
        aiModel: scored ? graded.model : null,
      },
    }),
    db.interviewReport.upsert({
      where: { sessionId: session.id },
      update: report,
      create: { sessionId: session.id, ...report },
    }),
  ]);

  return { scored, overall };
}

/**
 * The honest no-AI report: every question with the answer given, and no score.
 * Nothing here pretends to judge quality.
 */
function unscoredBreakdown(
  answers: { order: number; questionText: string; answerText: string | null }[],
): QuestionMark[] {
  return answers.map((a) => ({
    order: a.order,
    question: a.questionText,
    score: null,
    comment: (a.answerText ?? "").trim() ? "Recorded, but not marked." : "No answer was given.",
    whatToImprove: "",
    strongAnswerCovers: "",
  }));
}

function unscoredSummary(answered: number, total: number) {
  return (
    `You answered ${answered} of ${total} question${total === 1 ? "" : "s"}. This round could not be marked — ` +
    `the AI reviewer was unavailable, and we would rather show you nothing than a score we cannot stand behind. ` +
    `Your answers are saved, so you can ask for the report again from the round's page.`
  );
}

type Graded = {
  overall: number;
  communication: number;
  technical: number;
  confidence: number;
  dimensionScores: Record<string, number>;
  strengths: string[];
  weaknesses: string[];
  breakdown: QuestionMark[];
  improvementPlan: string[];
  recommendedTopics: string[];
  summary: string;
  model: string;
};

async function gradeWithAi(
  session: {
    id: string;
    userId: string;
    type: InterviewType;
    difficulty: PrepDifficulty;
    experience: PrepExperience;
    company: { name: string } | null;
    customCompany: string | null;
    role: { title: string } | null;
    customRole: string | null;
    answers: { order: number; questionText: string; answerText: string | null; stage: InterviewStage }[];
  },
  behavioural: boolean,
  weights: Record<string, number>,
): Promise<Graded | null> {
  if (!aiEnabled) return null;

  const dimensions = behavioural
    ? Object.keys(weights).length
      ? Object.keys(weights)
      : ["communication", "structure", "selfAwareness", "roleFit"]
    : Object.keys(weights).length
      ? Object.keys(weights)
      : ["technicalAccuracy", "problemSolving", "depth", "clarity"];

  const transcript = session.answers
    .map((a) => `Q${a.order} (${STAGE_LABELS[a.stage]}): ${a.questionText}\nA${a.order}: ${(a.answerText ?? "").trim() || "[no answer]"}`)
    .join("\n\n");

  const where = session.company?.name ?? session.customCompany;
  const what = session.role?.title ?? session.customRole;

  const system = [
    SECURITY_PREAMBLE,
    `You are marking a ${INTERVIEW_TYPE_LABELS[session.type].toLowerCase()} interview` +
      (where ? ` at ${where}` : "") +
      (what ? ` for a ${what}` : "") +
      `. The candidate is at ${session.experience.toLowerCase()} level and the round was set to ${session.difficulty.toLowerCase()} difficulty.`,
    "Mark what was actually said. Judge content, reasoning and specificity — never answer length. A short, precise answer beats a long, vague one.",
    "An unanswered question scores 0 and must still appear in the breakdown.",
    `dimensionScores must contain exactly these keys, each 0-100: ${dimensions.join(", ")}.`,
    "Quote or paraphrase the candidate's own words in each comment, so the feedback is clearly about their answer.",
    "Be fair but not generous: this is practice, and a flattering score wastes their time.",
  ].join("\n");

  const reply = await askStructured({
    system,
    prompt: wrapUntrusted("untrusted_answer", transcript, 10_000),
    responseSchema: buildEvaluationSchema(dimensions),
    validate: evaluationReply,
    temperature: 0.2,
    maxOutputTokens: 2000,
  });
  if (!reply) return null;

  const data = reply.data;

  // Weighted mean over the dimensions the rubric names; an unknown key counts once.
  let weighted = 0;
  let weightSum = 0;
  const dimensionScores: Record<string, number> = {};
  for (const [key, value] of Object.entries(data.dimensionScores)) {
    const weight = weights[key] ?? 1;
    weighted += value * weight;
    weightSum += weight;
    dimensionScores[key] = Number(value.toFixed(1));
  }

  const overall =
    weightSum > 0
      ? Number((weighted / weightSum).toFixed(2))
      : Number(((data.communication + data.technical + data.confidence) / 3).toFixed(2));

  // Keep the breakdown aligned to the real transcript, whatever order the model used.
  const byOrder = new Map(data.questionBreakdown.map((item) => [item.order, item]));
  const breakdown: QuestionMark[] = session.answers.map((a) => {
    const item = byOrder.get(a.order);
    const hasAnswer = (a.answerText ?? "").trim().length > 0;
    return {
      order: a.order,
      question: a.questionText,
      score: hasAnswer ? (item?.score ?? null) : 0,
      comment: item?.comment || (hasAnswer ? "Marked against the rubric." : "No answer was given."),
      whatToImprove: item?.whatToImprove ?? "",
      strongAnswerCovers: item?.strongAnswerCovers ?? "",
    };
  });

  return {
    overall,
    communication: Number(data.communication.toFixed(1)),
    technical: Number(data.technical.toFixed(1)),
    confidence: Number(data.confidence.toFixed(1)),
    dimensionScores,
    strengths: data.strengths,
    weaknesses: data.weaknesses,
    breakdown,
    improvementPlan: data.improvementPlan,
    recommendedTopics: data.recommendedTopics,
    summary: data.summary,
    model: reply.model,
  };
}

/**
 * Turns the AI's recommended topics into links into our own resource library,
 * so an improvement plan points at something the student already has access to
 * rather than at a search engine.
 */
async function matchResources(topics: string[], limit = 6): Promise<string[]> {
  if (topics.length === 0) return [];
  const needles = topics.map((t) => t.trim()).filter(Boolean).slice(0, 8);
  if (needles.length === 0) return [];

  const matches = await db.resource.findMany({
    where: {
      linkStatus: { not: "BROKEN" },
      OR: [
        { topics: { hasSome: needles } },
        ...needles.map((needle) => ({ title: { contains: needle, mode: "insensitive" as const } })),
      ],
    },
    select: { id: true },
    take: limit,
  });
  return matches.map((m) => m.id);
}

/* -------------------------------------------------------------------------- */
/* Reading back                                                                 */
/* -------------------------------------------------------------------------- */

export async function getInterview(userId: string, sessionId: string) {
  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: {
      company: { select: { name: true, interviewStyle: true } },
      role: { select: { title: true } },
      resume: { select: { id: true, originalFilename: true } },
      answers: { orderBy: { order: "asc" } },
      messages: { orderBy: { createdAt: "asc" } },
      report: true,
    },
  });
  if (!session) return null;

  return {
    ...session,
    /** Computed here rather than in a page, so no component reads the clock while rendering. */
    secondsRemaining: session.expiresAt
      ? Math.max(0, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000))
      : session.durationMinutes * 60,
  };
}

export function listInterviews(userId: string, take = 20) {
  return db.interviewSession.findMany({
    where: { userId },
    orderBy: { startedAt: "desc" },
    take,
    select: {
      id: true,
      type: true,
      status: true,
      overallScore: true,
      maxQuestions: true,
      secondsSpent: true,
      startedAt: true,
      completedAt: true,
      company: { select: { name: true } },
      customCompany: true,
      role: { select: { title: true } },
      customRole: true,
      report: { select: { ratingBand: true, isPartial: true, scoreDelta: true } },
      _count: { select: { answers: true } },
    },
  });
}

export async function deleteInterview(userId: string, sessionId: string) {
  const { count } = await db.interviewSession.deleteMany({ where: { id: sessionId, userId } });
  return { ok: count > 0 };
}

/**
 * Closes rounds whose clock ran out while the tab was shut, writing a partial
 * report from whatever was answered. Called from the maintenance cron.
 */
export async function expireStaleInterviews(graceMinutes = 10) {
  const cutoff = new Date(Date.now() - graceMinutes * 60_000);
  const stale = await db.interviewSession.findMany({
    where: { status: "IN_PROGRESS", expiresAt: { lt: cutoff } },
    select: { id: true, userId: true },
    take: 50,
  });

  let closed = 0;
  for (const session of stale) {
    const res = await finishInterview(session.userId, session.id, { partial: true });
    if (res.ok) closed++;
  }
  return closed;
}
