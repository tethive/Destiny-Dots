import "server-only";
import { z } from "zod";
import { aiEnabled } from "@/lib/ai";
import { db } from "@/lib/db";
import { deleteObject, readObject } from "@/lib/storage";
import { analyseAts, CITY, compareToJobDescription, EMAIL, PHONE, type AtsAnalysis } from "@/server/prep/ats";
import { arr, askStructured, num, obj, str } from "@/server/prep/ai";
import { SECURITY_PREAMBLE, wrapUntrusted } from "@/server/prep/prompts";
import { forgetResume, indexDocument } from "@/server/prep/rag";

/**
 * Uploaded CVs: reading them, pulling them apart, scoring them for ATS
 * readiness, and — only with the student's consent — letting the interview AI
 * use them to ask questions about their actual projects.
 *
 * Consent is not a checkbox we record and then ignore. Without it the file is
 * still parsed and still scored (both are local computation), but nothing is
 * sent to Google and nothing is added to the retrieval index.
 */

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export const RESUME_MIMES = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
} as const;

export type ResumeMime = keyof typeof RESUME_MIMES;

export function isResumeMime(mime: string): mime is ResumeMime {
  return mime in RESUME_MIMES;
}

/* -------------------------------------------------------------------------- */
/* Reading the file                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Pulls plain text out of a PDF or DOCX. Returns empty text rather than
 * throwing when the file cannot be read — a scanned CV is a finding to report
 * to the student, not an error.
 */
export async function extractText(bytes: Uint8Array, mime: ResumeMime): Promise<{ text: string; method: string }> {
  try {
    // mammoth and pdf-parse are loaded here rather than at the top of the file.
    // Both are in serverExternalPackages, so they are required from node_modules
    // at runtime instead of being bundled; importing them at module scope put
    // them in the module graph of every page that touches this file, including
    // ones that only read rows (/interview and /interview/cv), and a failure to
    // resolve them there took the whole page down with a 500 before it could
    // even redirect an anonymous visitor to the login screen. Loading them at
    // the point of use means only an actual upload can be affected, and the
    // catch below turns that into "could not read the file" for the student.
    if (RESUME_MIMES[mime] === "docx") {
      const { default: mammoth } = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      return { text: (result.value ?? "").trim(), method: "docx" };
    }

    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: bytes });
    try {
      const result = await parser.getText();
      return { text: (result.text ?? "").trim(), method: "pdf" };
    } finally {
      await parser.destroy();
    }
  } catch (e) {
    console.warn("[prep/resume] could not read the file:", e instanceof Error ? e.message : e);
    return { text: "", method: "failed" };
  }
}

/* -------------------------------------------------------------------------- */
/* Pulling it apart                                                             */
/* -------------------------------------------------------------------------- */

export type ParsedResume = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  professionalSummary: string | null;
  collegeUniversity: string | null;
  degree: string | null;
  graduationYear: string | null;
  technicalSkills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  technologies: string[];
  projects: unknown[];
  workExperience: unknown[];
  internships: unknown[];
  certifications: unknown[];
  achievements: unknown[];
  positionsOfResponsibility: unknown[];
};

/** What can be read out of the text with regexes alone. Always runs. */
export function deterministicExtract(rawText: string): ParsedResume {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const ats = analyseAts(rawText);

  const email = rawText.match(EMAIL)?.[0] ?? null;
  const phone = rawText.match(PHONE)?.[0] ?? null;

  // The name is usually the first line, unless the first line is the email,
  // a phone number or a section heading.
  const first = lines[0] ?? "";
  const looksLikeName = first.length > 2 && first.length < 60 && !/[@\d]|resume|curriculum/i.test(first);

  const year = rawText.match(/\b(20[1-3]\d)\s*[-–]\s*(20[2-3]\d|present)\b/i)?.[2] ?? rawText.match(/\b(20[2-3]\d)\b/)?.[1] ?? null;
  const degree = rawText.match(/\b(B\.?Tech|B\.?E\.?|M\.?Tech|M\.?E\.?|B\.?Sc|M\.?Sc|BCA|MCA|MBA|Bachelor[^\n,.]{0,30}|Master[^\n,.]{0,30})\b/i)?.[0]?.trim() ?? null;
  const college = rawText.match(/\b[A-Z][A-Za-z.&' ]{3,60}(?:University|Institute of Technology|College|Institute)\b/)?.[0]?.trim() ?? null;

  return {
    fullName: looksLikeName ? first : null,
    email,
    phone,
    location: rawText.match(CITY)?.[0] ?? null,
    professionalSummary: lines.slice(1, 4).join(" ").slice(0, 400) || null,
    collegeUniversity: college,
    degree,
    graduationYear: year && /^20/.test(year) ? year : null,
    technicalSkills: [...ats.skills.languages, ...ats.skills.frameworks, ...ats.skills.tools, ...ats.skills.other],
    programmingLanguages: ats.skills.languages,
    frameworks: ats.skills.frameworks,
    technologies: ats.skills.tools,
    projects: [],
    workExperience: [],
    internships: [],
    certifications: [],
    achievements: [],
    positionsOfResponsibility: [],
  };
}

const entry = obj({ name: str(), description: str(), detail: str() });

const structuredReply = z.object({
  fullName: z.string().trim().default(""),
  email: z.string().trim().default(""),
  phone: z.string().trim().default(""),
  location: z.string().trim().default(""),
  professionalSummary: z.string().trim().default(""),
  collegeUniversity: z.string().trim().default(""),
  degree: z.string().trim().default(""),
  graduationYear: z.string().trim().default(""),
  technicalSkills: z.array(z.string().trim()).max(60).default([]),
  programmingLanguages: z.array(z.string().trim()).max(30).default([]),
  frameworks: z.array(z.string().trim()).max(30).default([]),
  technologies: z.array(z.string().trim()).max(40).default([]),
  projects: z.array(z.object({ name: z.string().default(""), description: z.string().default(""), detail: z.string().default("") })).max(12).default([]),
  workExperience: z.array(z.object({ name: z.string().default(""), description: z.string().default(""), detail: z.string().default("") })).max(12).default([]),
  internships: z.array(z.object({ name: z.string().default(""), description: z.string().default(""), detail: z.string().default("") })).max(12).default([]),
  certifications: z.array(z.string().trim()).max(20).default([]),
  achievements: z.array(z.string().trim()).max(20).default([]),
  positionsOfResponsibility: z.array(z.string().trim()).max(20).default([]),
});

const structuredSchema = obj({
  fullName: str(),
  email: str(),
  phone: str(),
  location: str("City only."),
  professionalSummary: str(),
  collegeUniversity: str(),
  degree: str(),
  graduationYear: str("Four digits."),
  technicalSkills: arr(str()),
  programmingLanguages: arr(str()),
  frameworks: arr(str()),
  technologies: arr(str("Databases, cloud platforms and tools.")),
  projects: arr(entry),
  workExperience: arr(entry),
  internships: arr(entry),
  certifications: arr(str()),
  achievements: arr(str()),
  positionsOfResponsibility: arr(str()),
});

/**
 * Asks the model to structure the CV, then keeps the regex findings wherever
 * the model left a field blank. Contact details prefer the regex: an email
 * matched against the text is more trustworthy than one a model retyped.
 */
export async function extractStructured(rawText: string, aiConsent: boolean): Promise<ParsedResume> {
  const base = deterministicExtract(rawText);
  if (!aiConsent || !aiEnabled || !rawText.trim()) return base;

  const reply = await askStructured({
    system: [
      SECURITY_PREAMBLE,
      "Pull the candidate's CV into structured fields. Copy what is written; never infer, embellish or add a skill that is not in the text.",
      "Leave a field empty rather than guessing. For projects, work experience and internships: name is the title, description is one line on what it does, detail is the technologies and the outcome.",
    ].join("\n"),
    prompt: wrapUntrusted("untrusted_resume", rawText, 9000),
    responseSchema: structuredSchema,
    validate: structuredReply,
    temperature: 0.1,
    maxOutputTokens: 1600,
  });
  if (!reply) return base;

  const ai = reply.data;
  const pick = (value: string, fallback: string | null) => value.trim() || fallback;
  const merge = (value: string[], fallback: string[]) => (value.length ? [...new Set(value.map((s) => s.trim()).filter(Boolean))] : fallback);

  return {
    // A matched regex beats a retyped string for anything we will contact them on.
    email: base.email ?? pick(ai.email, null),
    phone: base.phone ?? pick(ai.phone, null),
    fullName: pick(ai.fullName, base.fullName),
    location: pick(ai.location, base.location),
    professionalSummary: pick(ai.professionalSummary, base.professionalSummary),
    collegeUniversity: pick(ai.collegeUniversity, base.collegeUniversity),
    degree: pick(ai.degree, base.degree),
    graduationYear: pick(ai.graduationYear, base.graduationYear),
    technicalSkills: merge(ai.technicalSkills, base.technicalSkills),
    programmingLanguages: merge(ai.programmingLanguages, base.programmingLanguages),
    frameworks: merge(ai.frameworks, base.frameworks),
    technologies: merge(ai.technologies, base.technologies),
    projects: ai.projects,
    workExperience: ai.workExperience,
    internships: ai.internships,
    certifications: ai.certifications,
    achievements: ai.achievements,
    positionsOfResponsibility: ai.positionsOfResponsibility,
  };
}

/* -------------------------------------------------------------------------- */
/* The judgement layer                                                          */
/* -------------------------------------------------------------------------- */

const insightsReply = z.object({
  strengths: z.array(z.string().trim().min(1)).max(6).default([]),
  rewrites: z
    .array(z.object({ before: z.string().default(""), after: z.string().default(""), why: z.string().default("") }))
    .max(5)
    .default([]),
  roleFit: z
    .array(
      z.object({
        role: z.string().trim().min(1),
        fitPercent: z.number().min(0).max(100),
        whyItFits: z.string().default(""),
        missing: z.array(z.string().trim()).max(5).default([]),
      }),
    )
    .max(4)
    .default([]),
  skillsToAdd: z
    .array(z.object({ skill: z.string().trim().min(1), whyNow: z.string().default(""), firstStep: z.string().default("") }))
    .max(4)
    .default([]),
});

const insightsSchema = obj({
  strengths: arr(str("Something genuinely good about this CV, quoting it.")),
  rewrites: arr(obj({ before: str("A bullet as written."), after: str("The same bullet, rewritten."), why: str() })),
  roleFit: arr(
    obj({
      role: str(),
      fitPercent: num("0-100"),
      whyItFits: str(),
      missing: arr(str("Something specific this CV lacks for this role.")),
    }),
  ),
  skillsToAdd: arr(obj({ skill: str(), whyNow: str(), firstStep: str() })),
},
  // All four are the feature. Gemini fills declared properties but skips
  // optional ones freely, and a missing `roleFit` silently empties the "where to
  // learn what you are missing" block on the CV page.
  //
  // `structuredSchema` above is deliberately left optional: that one extracts
  // the CV's own fields, and a required field is one the model would invent
  // rather than leave for the regex fallback to fill.
  ["strengths", "rewrites", "roleFit", "skillsToAdd"],
);

export type AtsInsights = z.infer<typeof insightsReply>;

/**
 * The parts of a CV review that need judgement: what is good, how to rewrite a
 * weak bullet, which roles fit, what to learn next.
 *
 * Returns null when AI is off or declined. Callers must render nothing in those
 * sections rather than substituting a generic list — a made-up role fit is
 * worse than an absent one.
 */
export async function generateInsights(rawText: string, ats: AtsAnalysis, aiConsent: boolean): Promise<AtsInsights | null> {
  if (!aiConsent || !aiEnabled || !rawText.trim() || ats.looksUnreadable) return null;

  const reply = await askStructured({
    system: [
      SECURITY_PREAMBLE,
      "You are reviewing a student's CV for entry-level technical roles in India.",
      "A separate mechanical check has already scored formatting, contact details, sections and keywords — do not repeat it.",
      `That check scored ${ats.score}/100 and found these skills: ${[...ats.skills.languages, ...ats.skills.frameworks, ...ats.skills.tools].slice(0, 25).join(", ") || "none"}.`,
      "Your job is the judgement it cannot make: what is actually strong here, how to rewrite the weakest bullets, which roles this person could apply for today, and what to learn next.",
      "Ground every claim in the CV's own words. Suggest a role only if the CV supports it; a fitPercent is your honest estimate, not encouragement.",
      "For rewrites, quote the bullet as written in `before` and rewrite it in `after`. Never invent an achievement or a number the candidate did not claim.",
    ].join("\n"),
    prompt: wrapUntrusted("untrusted_resume", rawText, 7000),
    responseSchema: insightsSchema,
    validate: insightsReply,
    temperature: 0.3,
    maxOutputTokens: 1800,
  });

  return reply?.data ?? null;
}

/* -------------------------------------------------------------------------- */
/* Storing a CV                                                                 */
/* -------------------------------------------------------------------------- */

export type SaveResumeInput = {
  fileKey: string;
  originalFilename: string;
  mime: ResumeMime;
  fileSizeBytes: number;
  aiConsent: boolean;
  /** Replace this CV instead of adding another. */
  replaceId?: string | null;
};

/**
 * Reads the uploaded file back out of storage, parses it, scores it, and —
 * with consent — indexes it for the interview AI. The bytes never pass through
 * a server action payload: the browser uploads straight to the bucket and this
 * only ever sees the key.
 */
export async function saveResume(userId: string, input: SaveResumeInput) {
  const bytes = await readObject(input.fileKey);
  if (bytes.length === 0 || bytes.length > MAX_RESUME_BYTES) {
    await deleteObject(input.fileKey).catch(() => {});
    return { ok: false as const, error: "That file is empty or too large." };
  }

  const { text, method } = await extractText(bytes, input.mime);
  const parsed = await extractStructured(text, input.aiConsent);
  const ats = analyseAts(text, parsed);
  const insights = await generateInsights(text, ats, input.aiConsent);

  const previous = input.replaceId
    ? await db.resumeUpload.findFirst({ where: { id: input.replaceId, userId }, select: { id: true, fileKey: true } })
    : null;

  const fields = {
    fileKey: input.fileKey,
    originalFilename: input.originalFilename.slice(0, 200),
    fileType: RESUME_MIMES[input.mime],
    fileSizeBytes: input.fileSizeBytes,
    extractionMethod: method,
    aiConsent: input.aiConsent,
    isConfirmed: false,
    rawText: text,
    atsScore: ats.score,
  };

  const resume = previous
    ? await db.resumeUpload.update({ where: { id: previous.id }, data: fields })
    : await db.resumeUpload.create({ data: { userId, ...fields } });

  await db.resumeParsed.upsert({
    where: { resumeId: resume.id },
    update: { ...toParsedRow(parsed), atsAnalysis: { ...ats, insights }, jdAnalysis: {} },
    create: { resumeId: resume.id, ...toParsedRow(parsed), atsAnalysis: { ...ats, insights } },
  });

  // Replacing a CV must not leave the old file or its vectors behind.
  if (previous && previous.fileKey !== input.fileKey) {
    await deleteObject(previous.fileKey).catch(() => {});
    await forgetResume(previous.id);
  }

  if (input.aiConsent) await indexResume(resume.id, userId, text, parsed);
  else await forgetResume(resume.id);

  return { ok: true as const, resumeId: resume.id, ats, insights };
}

function toParsedRow(parsed: ParsedResume) {
  return {
    fullName: parsed.fullName,
    email: parsed.email,
    phone: parsed.phone,
    location: parsed.location,
    professionalSummary: parsed.professionalSummary,
    collegeUniversity: parsed.collegeUniversity,
    degree: parsed.degree,
    graduationYear: parsed.graduationYear,
    technicalSkills: parsed.technicalSkills,
    programmingLanguages: parsed.programmingLanguages,
    frameworks: parsed.frameworks,
    technologies: parsed.technologies,
    projects: parsed.projects as object[],
    workExperience: parsed.workExperience as object[],
    internships: parsed.internships as object[],
    certifications: parsed.certifications as object[],
    achievements: parsed.achievements as object[],
    positionsOfResponsibility: parsed.positionsOfResponsibility as object[],
  };
}

/**
 * Indexes a CV in three slices — overview, projects, skills — so a question
 * about a project retrieves the project rather than the whole document.
 */
async function indexResume(resumeId: string, userId: string, rawText: string, parsed: ParsedResume) {
  const slices: { type: "resume" | "project" | "skill"; suffix: string; title: string; content: string }[] = [];

  const overview = [
    parsed.professionalSummary && `Summary: ${parsed.professionalSummary}`,
    parsed.degree && `Degree: ${parsed.degree}`,
    parsed.collegeUniversity && `College: ${parsed.collegeUniversity}`,
    parsed.graduationYear && `Graduating: ${parsed.graduationYear}`,
    parsed.workExperience.length > 0 && `Experience: ${JSON.stringify(parsed.workExperience)}`,
    parsed.internships.length > 0 && `Internships: ${JSON.stringify(parsed.internships)}`,
    parsed.certifications.length > 0 && `Certifications: ${parsed.certifications.join(", ")}`,
    parsed.achievements.length > 0 && `Achievements: ${parsed.achievements.join(", ")}`,
  ]
    .filter(Boolean)
    .join("\n");
  slices.push({ type: "resume", suffix: "", title: "CV overview", content: overview || rawText });

  if (parsed.projects.length > 0) {
    slices.push({ type: "project", suffix: ":projects", title: "Projects", content: JSON.stringify(parsed.projects) });
  }
  const skills = [...parsed.technicalSkills];
  if (skills.length > 0) {
    slices.push({ type: "skill", suffix: ":skills", title: "Skills", content: `Skills: ${skills.join(", ")}` });
  }

  for (const slice of slices) {
    if (!slice.content.trim()) continue;
    await indexDocument({
      title: slice.title,
      content: slice.content,
      documentType: slice.type,
      sourceRef: `resume:${resumeId}${slice.suffix}`,
      userId,
      resumeId,
      force: true,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Using and managing a CV                                                      */
/* -------------------------------------------------------------------------- */

/** Scores a CV against a pasted job description. No AI needed. */
export async function compareWithJd(userId: string, resumeId: string, jobDescription: string) {
  const resume = await db.resumeUpload.findFirst({ where: { id: resumeId, userId }, select: { id: true, rawText: true } });
  if (!resume) return { ok: false as const, error: "That CV no longer exists." };
  if (!jobDescription.trim()) return { ok: false as const, error: "Paste the job description first." };

  const comparison = compareToJobDescription(resume.rawText, jobDescription.slice(0, 20_000));
  await db.resumeParsed.updateMany({
    where: { resumeId: resume.id },
    data: { jdAnalysis: { ...comparison, comparedAt: new Date().toISOString() } },
  });
  return { ok: true as const, comparison };
}

export function listResumes(userId: string) {
  return db.resumeUpload.findMany({
    where: { userId },
    orderBy: { uploadedAt: "desc" },
    select: {
      id: true,
      originalFilename: true,
      fileType: true,
      fileSizeBytes: true,
      atsScore: true,
      aiConsent: true,
      isConfirmed: true,
      uploadedAt: true,
    },
  });
}

export function getResume(userId: string, resumeId: string) {
  return db.resumeUpload.findFirst({ where: { id: resumeId, userId }, include: { parsed: true } });
}

export function latestResume(userId: string) {
  return db.resumeUpload.findFirst({ where: { userId }, orderBy: { uploadedAt: "desc" }, include: { parsed: true } });
}

/** Saves the student's corrections to the parsed fields. */
export async function confirmParsed(userId: string, resumeId: string, edits: Partial<ParsedResume>) {
  const resume = await db.resumeUpload.findFirst({ where: { id: resumeId, userId }, select: { id: true, rawText: true, aiConsent: true } });
  if (!resume) return { ok: false as const, error: "That CV no longer exists." };

  const current = await db.resumeParsed.findUnique({ where: { resumeId: resume.id } });
  const merged = { ...(current ? fromParsedRow(current) : deterministicExtract(resume.rawText)), ...edits };

  await db.resumeParsed.upsert({
    where: { resumeId: resume.id },
    update: toParsedRow(merged),
    create: { resumeId: resume.id, ...toParsedRow(merged) },
  });
  await db.resumeUpload.update({ where: { id: resume.id }, data: { isConfirmed: true } });

  // Corrections change what the interview AI should know about them.
  if (resume.aiConsent) await indexResume(resume.id, userId, resume.rawText, merged);
  return { ok: true as const };
}

function fromParsedRow(row: {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  professionalSummary: string | null;
  collegeUniversity: string | null;
  degree: string | null;
  graduationYear: string | null;
  technicalSkills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  technologies: string[];
  projects: unknown;
  workExperience: unknown;
  internships: unknown;
  certifications: unknown;
  achievements: unknown;
  positionsOfResponsibility: unknown;
}): ParsedResume {
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    ...row,
    projects: list(row.projects),
    workExperience: list(row.workExperience),
    internships: list(row.internships),
    certifications: list(row.certifications),
    achievements: list(row.achievements),
    positionsOfResponsibility: list(row.positionsOfResponsibility),
  };
}

/** Changes consent on an existing CV, indexing or forgetting it to match. */
export async function setAiConsent(userId: string, resumeId: string, consent: boolean) {
  const resume = await db.resumeUpload.findFirst({ where: { id: resumeId, userId }, include: { parsed: true } });
  if (!resume) return { ok: false as const, error: "That CV no longer exists." };

  await db.resumeUpload.update({ where: { id: resume.id }, data: { aiConsent: consent } });
  if (consent) {
    const parsed = resume.parsed ? fromParsedRow(resume.parsed) : deterministicExtract(resume.rawText);
    await indexResume(resume.id, userId, resume.rawText, parsed);
  } else {
    await forgetResume(resume.id);
    // Withdrawing consent also stops rounds already set up to use it.
    await db.interviewSession.updateMany({ where: { userId, resumeId: resume.id, status: "IN_PROGRESS" }, data: { resumeId: null } });
  }
  return { ok: true as const };
}

/** Removes the CV, its parsed fields, its vectors and the file itself. */
export async function deleteResume(userId: string, resumeId: string) {
  const resume = await db.resumeUpload.findFirst({ where: { id: resumeId, userId }, select: { id: true, fileKey: true } });
  if (!resume) return { ok: false as const, error: "That CV no longer exists." };

  await forgetResume(resume.id);
  await db.resumeUpload.delete({ where: { id: resume.id } });
  await deleteObject(resume.fileKey).catch(() => {});
  return { ok: true as const };
}
