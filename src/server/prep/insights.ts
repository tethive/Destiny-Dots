import "server-only";

import { db } from "@/lib/db";
import { Prisma, type TestSection } from "@/generated/prisma/client";
import { SECTION_LABELS, WEAK_TOPIC_THRESHOLD } from "@/server/prep/tests";

/**
 * Progress a student can act on.
 *
 * Everything here is derived from attempts they have already finished — we
 * store no separate statistics table, because a second copy of the truth goes
 * stale the first time a question is retired or an attempt is deleted.
 *
 * The aggregates run in Postgres rather than in Node. The module this was
 * ported from pulled every attempt and every answer back to compute averages
 * in JavaScript, which is the same mistake that drove the database egress
 * bill: the numbers are small, the rows they come from are not.
 */

export type TrendPoint = {
  /** ISO date, so the chart can sort without parsing a label. */
  date: string;
  label: string;
  percentage: number;
  accuracy: number;
  section: string;
};

export type SectionStat = {
  section: TestSection;
  label: string;
  attempted: number;
  correct: number;
  accuracy: number;
  /** Median seconds per question, which survives one abandoned tab better than a mean. */
  medianSeconds: number;
};

export type TopicStat = {
  topic: string;
  attempted: number;
  correct: number;
  accuracy: number;
};

export type StreakInfo = {
  current: number;
  longest: number;
  /** ISO dates, most recent first, that had any finished activity. */
  activeDays: string[];
  practisedToday: boolean;
};

/** Days are counted in IST, because that is the day a student in India means. */
const IST_OFFSET_MINUTES = 330;

function istDateKey(d: Date) {
  return new Date(d.getTime() + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

function dayBefore(key: string) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Score trend, newest last so a chart reads left to right. */
export async function scoreTrend(userId: string, limit = 30): Promise<TrendPoint[]> {
  const rows = await db.testAttempt.findMany({
    where: { userId, status: "SUBMITTED" },
    orderBy: { submittedAt: "desc" },
    take: limit,
    select: {
      submittedAt: true,
      score: true,
      accuracy: true,
      correctAnswers: true,
      totalQuestions: true,
      sections: true,
    },
  });

  return rows
    .filter((r) => r.submittedAt)
    .reverse()
    .map((r) => {
      const sections = Array.isArray(r.sections) ? (r.sections as string[]) : [];
      return {
        date: r.submittedAt!.toISOString(),
        label: r.submittedAt!.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        percentage: Math.round(r.score),
        accuracy: Math.round(r.accuracy),
        section: sections.length === 1 ? (SECTION_LABELS[sections[0] as TestSection] ?? "Mixed") : "Mixed",
      };
    });
}

/**
 * Accuracy and pace per section.
 *
 * `secondsSpent` on an answer is browser-measured dwell time, which is the only
 * clock that knows how long a question was actually on screen. A median rather
 * than a mean, so one question left open over lunch does not swamp the figure.
 */
export async function sectionStats(userId: string): Promise<SectionStat[]> {
  const rows = await db.$queryRaw<
    { section: TestSection; attempted: bigint; correct: bigint; median: number | null }[]
  >(Prisma.sql`
    SELECT q."section" AS section,
           COUNT(*) AS attempted,
           COUNT(*) FILTER (WHERE a."isCorrect") AS correct,
           PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY a."secondsSpent") AS median
      FROM "TestAnswer" a
      JOIN "TestQuestion" q ON q."id" = a."questionId"
      JOIN "TestAttempt" t ON t."id" = a."attemptId"
     WHERE t."userId" = ${userId}
       AND t."status" = 'SUBMITTED'
       AND a."selectedOption" IS NOT NULL
     GROUP BY q."section"
     ORDER BY COUNT(*) DESC
  `);

  return rows.map((r) => {
    const attempted = Number(r.attempted);
    const correct = Number(r.correct);
    return {
      section: r.section,
      label: SECTION_LABELS[r.section] ?? r.section,
      attempted,
      correct,
      accuracy: attempted ? Math.round((correct / attempted) * 100) : 0,
      medianSeconds: Math.round(r.median ?? 0),
    };
  });
}

/**
 * Topics worth revising, worst first.
 *
 * A topic needs at least `minAttempts` answers before it can be called weak —
 * one wrong answer out of one is noise, and telling a student to revise a
 * whole topic on that basis wastes their evening.
 */
export async function weakTopics(userId: string, minAttempts = 3, limit = 8): Promise<TopicStat[]> {
  const rows = await db.$queryRaw<{ topic: string; attempted: bigint; correct: bigint }[]>(Prisma.sql`
    SELECT q."topic" AS topic,
           COUNT(*) AS attempted,
           COUNT(*) FILTER (WHERE a."isCorrect") AS correct
      FROM "TestAnswer" a
      JOIN "TestQuestion" q ON q."id" = a."questionId"
      JOIN "TestAttempt" t ON t."id" = a."attemptId"
     WHERE t."userId" = ${userId}
       AND t."status" = 'SUBMITTED'
       AND a."selectedOption" IS NOT NULL
       AND q."topic" IS NOT NULL
     GROUP BY q."topic"
    HAVING COUNT(*) >= ${minAttempts}
       AND (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(*) < ${WEAK_TOPIC_THRESHOLD}
     ORDER BY (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(*) ASC, COUNT(*) DESC
     LIMIT ${limit}
  `);

  return rows.map((r) => {
    const attempted = Number(r.attempted);
    const correct = Number(r.correct);
    return { topic: r.topic, attempted, correct, accuracy: Math.round((correct / attempted) * 100) };
  });
}

/** The opposite list, for the hub: what they are reliably good at. */
export async function strongTopics(userId: string, minAttempts = 3, limit = 5): Promise<TopicStat[]> {
  const rows = await db.$queryRaw<{ topic: string; attempted: bigint; correct: bigint }[]>(Prisma.sql`
    SELECT q."topic" AS topic,
           COUNT(*) AS attempted,
           COUNT(*) FILTER (WHERE a."isCorrect") AS correct
      FROM "TestAnswer" a
      JOIN "TestQuestion" q ON q."id" = a."questionId"
      JOIN "TestAttempt" t ON t."id" = a."attemptId"
     WHERE t."userId" = ${userId}
       AND t."status" = 'SUBMITTED'
       AND a."selectedOption" IS NOT NULL
       AND q."topic" IS NOT NULL
     GROUP BY q."topic"
    HAVING COUNT(*) >= ${minAttempts}
       AND (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(*) >= 0.8
     ORDER BY (COUNT(*) FILTER (WHERE a."isCorrect"))::float / COUNT(*) DESC, COUNT(*) DESC
     LIMIT ${limit}
  `);
  return rows.map((r) => {
    const attempted = Number(r.attempted);
    const correct = Number(r.correct);
    return { topic: r.topic, attempted, correct, accuracy: Math.round((correct / attempted) * 100) };
  });
}

/**
 * Practice streak, counted in IST days on which something was finished.
 *
 * Today not being practised yet does not break a streak — it only stops
 * growing. Breaking someone's streak at midnight for not having practised yet
 * on a day that has barely started is a punishment for nothing.
 */
export async function streak(userId: string): Promise<StreakInfo> {
  const [tests, interviews] = await Promise.all([
    db.testAttempt.findMany({
      where: { userId, status: "SUBMITTED", submittedAt: { not: null } },
      select: { submittedAt: true },
      orderBy: { submittedAt: "desc" },
      take: 400,
    }),
    db.interviewSession.findMany({
      where: { userId, completedAt: { not: null } },
      select: { completedAt: true },
      orderBy: { completedAt: "desc" },
      take: 400,
    }),
  ]);

  const days = new Set<string>();
  for (const t of tests) if (t.submittedAt) days.add(istDateKey(t.submittedAt));
  for (const i of interviews) if (i.completedAt) days.add(istDateKey(i.completedAt));

  const activeDays = [...days].sort().reverse();
  const today = istDateKey(new Date());
  const practisedToday = days.has(today);

  let current = 0;
  let cursor = practisedToday ? today : dayBefore(today);
  while (days.has(cursor)) {
    current += 1;
    cursor = dayBefore(cursor);
  }

  let longest = 0;
  let run = 0;
  const ascending = [...activeDays].reverse();
  for (let i = 0; i < ascending.length; i += 1) {
    run = i > 0 && ascending[i - 1] === dayBefore(ascending[i]) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  return { current, longest, activeDays, practisedToday };
}

/** Headline counts for the hub and the analytics page. */
export async function overview(userId: string) {
  const [tests, interviews, answers, resumes, best] = await Promise.all([
    db.testAttempt.count({ where: { userId, status: "SUBMITTED" } }),
    db.interviewSession.count({ where: { userId, status: "COMPLETED" } }),
    db.testAnswer.count({ where: { attempt: { userId, status: "SUBMITTED" }, selectedOption: { not: null } } }),
    db.resumeUpload.count({ where: { userId } }),
    db.testAttempt.aggregate({
      where: { userId, status: "SUBMITTED" },
      _max: { score: true },
      _avg: { score: true },
    }),
  ]);

  return {
    tests,
    interviews,
    questionsAnswered: answers,
    resumes,
    bestPercentage: Math.round(best._max?.score ?? 0),
    averagePercentage: Math.round(best._avg?.score ?? 0),
  };
}

/**
 * Destiny Dots resources that teach the topics a student is weak on.
 *
 * Matched against `Resource.topics`, the same field the catalogue uses, so a
 * recommendation here always points at something that actually exists. If
 * nothing matches we return nothing — a recommendation we cannot stand behind
 * is worse than an empty section.
 */
export async function resourcesForTopics(topics: string[], limit = 6) {
  if (topics.length === 0) return [];
  return db.resource.findMany({
    where: { topics: { hasSome: topics }, linkStatus: { not: "BROKEN" } },
    select: { id: true, title: true, url: true, type: true, duration: true, topics: true, isPremium: true },
    take: limit,
    orderBy: { createdAt: "desc" },
  });
}

/** Dots whose topicKey matches a weak topic, so a student can jump into the path. */
export async function dotsForTopics(topics: string[], limit = 5) {
  if (topics.length === 0) return [];
  const lowered = topics.map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  return db.dot.findMany({
    where: { topicKey: { in: lowered } },
    select: {
      id: true,
      title: true,
      topicKey: true,
      isFree: true,
      path: { select: { slug: true, title: true, domainTag: true } },
    },
    take: limit,
  });
}

/**
 * Dots that teach the skills a CV is missing.
 *
 * `dotsForTopics` matches `topicKey` exactly, which works for the question
 * bank's own topics but not for skills lifted from a job description — those
 * arrive as "Kubernetes" or "Terraform", not as a topic key. This searches dot
 * titles instead, so the ATS report can end in somewhere to go rather than a
 * list of things the student lacks.
 *
 * One query per skill, each capped at `perSkill` rows. A single query with an
 * OR and one global `take` looks cheaper but is wrong: the window fills with
 * whichever skill sorts first and the rest come back empty — "Terraform" went
 * missing that way even though three dots teach it. Eight queries of two narrow
 * rows move less data than one of forty, and every skill gets its share.
 *
 * A skill with no title match falls back to a description match, which is how
 * "Cryptography" finds the 78 dots that cover it without a dot named for it.
 * Skills that match nothing at all are dropped — pointing at nothing is worse
 * than saying nothing.
 */
/**
 * Words that carry no technology in them, so a gap phrase reduced to these has
 * nothing worth looking up.
 */
const GAP_STOPWORDS = new Set([
  "experience", "knowledge", "advanced", "basic", "strong", "deep", "extensive", "familiarity",
  "understanding", "proficiency", "exposure", "hands", "with", "like", "such", "and", "or", "of",
  "in", "for", "the", "a", "an", "to", "on", "using", "working", "libraries", "library", "tools",
  "frameworks", "framework", "systems", "concepts", "principles", "practices", "patterns", "skills",
  "more", "other", "various", "including", "etc", "level", "based", "related",
]);

/**
 * Turns one gap into the things worth searching for.
 *
 * A gap from a pasted job description is already a bare skill ("Kafka"), but one
 * the AI writes is prose — "Experience with message brokers like RabbitMQ or
 * Kafka" — and no dot is titled that. So the phrase is tried whole first, then
 * broken into the terms inside it that look like technologies: a capital after
 * the first word, an internal capital, or a digit.
 */
function gapTerms(gap: string) {
  const phrase = gap.trim();
  const words = phrase.split(/[^A-Za-z0-9+#.]+/).filter(Boolean);
  const usable = words.filter((w) => w.length >= 3 && !GAP_STOPWORDS.has(w.toLowerCase()));

  // A capital anywhere but the sentence's own first letter, or a digit, reads as
  // a product name rather than ordinary prose.
  const technical = usable.filter(
    (w) => (words.indexOf(w) > 0 && /^[A-Z]/.test(w)) || /[A-Z0-9]/.test(w.slice(1)),
  );

  // Last resort: the ordinary words left, which carry the topic even when no
  // product is named — "Advanced cloud architecture knowledge" has no brand in
  // it, but "cloud" and "architecture" are both things we teach. Longer words
  // only, so this stays on-topic instead of matching half the catalogue.
  const topical = usable.filter((w) => w.length >= 5 && !technical.includes(w));

  return {
    // Specific enough to trust against a description as well as a title.
    specific: [...new Set([phrase, ...technical])],
    // Ordinary words, used only when the phrase named no product at all. If it
    // did name one, that is what the student is missing: "State management
    // libraries like Redux or Zustand" should find nothing when the catalogue
    // teaches neither, rather than offer a dot on TCP connection states.
    topical: technical.length > 0 ? [] : [...new Set(topical)],
  };
}

/** The shape `dotsForSkills` selects, so the no-match case keeps the same type. */
type SkillDot = {
  id: string;
  title: string;
  order: number;
  isFree: boolean;
  path: { slug: string; title: string; domainTag: string };
};

export async function dotsForSkills(skills: string[], perSkill = 2) {
  const wanted = [...new Set(skills.map((s) => s.trim()).filter((s) => s.length > 1))].slice(0, 8);
  if (wanted.length === 0) return [];

  const select = {
    id: true,
    title: true,
    order: true,
    isFree: true,
    path: { select: { slug: true, title: true, domainTag: true } },
  } as const;

  const groups = await Promise.all(
    wanted.map(async (skill) => {
      const { specific, topical } = gapTerms(skill);

      // Two dots can carry the same title in different paths, and showing the
      // same lesson twice reads as a bug.
      const firstDistinct = (rows: SkillDot[]) => {
        const seen = new Set<string>();
        return rows.filter((r) => !seen.has(r.title) && seen.add(r.title)).slice(0, perSkill);
      };
      const look = async (where: object) =>
        firstDistinct(
          await db.dot.findMany({
            where: { path: { isPublished: true }, ...where },
            select,
            take: perSkill * 3,
            orderBy: [{ isFree: "desc" }, { order: "asc" }],
          }),
        );

      // Most specific first: the whole phrase, then the products named in it,
      // by title before description. Ordinary words are tried last and only
      // against titles.
      for (const term of specific) {
        const hit = await look({ title: { contains: term, mode: "insensitive" } });
        if (hit.length > 0) return { skill, dots: hit };
      }
      for (const term of specific) {
        const hit = await look({ description: { contains: term, mode: "insensitive" } });
        if (hit.length > 0) return { skill, dots: hit };
      }
      for (const term of topical) {
        const hit = await look({ title: { contains: term, mode: "insensitive" } });
        if (hit.length > 0) return { skill, dots: hit };
      }

      return { skill, dots: [] as SkillDot[] };
    }),
  );

  return groups.filter((group) => group.dots.length > 0);
}
