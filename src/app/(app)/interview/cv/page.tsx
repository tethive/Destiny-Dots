import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, CircleAlert, FileUser, GraduationCap, Sparkles, X } from "lucide-react";
import { EmptyState, PageHeader, StatCard } from "@/components/app/page-header";
import { ConsentToggle } from "@/components/prep/consent-toggle";
import { DeleteResume } from "@/components/prep/delete-resume";
import { JdCompare } from "@/components/prep/jd-compare";
import { ResumeUpload } from "@/components/prep/resume-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { aiEnabled } from "@/lib/ai";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { AtsAnalysis } from "@/server/prep/ats";
import type { AtsInsights } from "@/server/prep/resume";
import { dotsForSkills } from "@/server/prep/insights";
import { latestResume, listResumes } from "@/server/prep/resume";

export const metadata: Metadata = { title: "CV review" };

type JdAnalysis = {
  matchPercent: number;
  matched: string[];
  missing: string[];
  missingPhrases: string[];
  skillsWanted: number;
  comparedAt?: string;
};

export default async function CvPage() {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview/cv");

  const [resume, all] = await Promise.all([latestResume(user.id), listResumes(user.id)]);

  const analysis = resume?.parsed?.atsAnalysis as (AtsAnalysis & { insights: AtsInsights | null }) | null | undefined;
  const jd = resume?.parsed?.jdAnalysis as JdAnalysis | null | undefined;
  const insights = analysis?.insights ?? null;
  // Everything the CV is short of: the pasted job description first, then the
  // role-fit gaps when AI filled them in, so one lookup covers both.
  const gaps = [...(jd?.missing ?? []), ...(insights?.roleFit ?? []).flatMap((r) => r.missing)];
  const learnThese = gaps.length > 0 ? await dotsForSkills(gaps) : [];

  return (
    <div className="mx-auto max-w-3xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/interview"><ArrowLeft data-icon="inline-start" /> Interview prep</Link>
      </Button>

      <PageHeader
        title="CV review"
        description="Scored the way an applicant tracking system reads it: can it find your details, your sections and your skills. Every point is explained."
      />

      {!resume ? (
        <>
          <ResumeUpload aiAvailable={aiEnabled} />
          <div className="mt-6">
            <EmptyState
              icon={FileUser}
              title="No CV yet"
              description="Upload one to see your ATS score, what is missing, and how you match any job description you paste in."
            />
          </div>
        </>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-xs">
            <FileUser className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{resume.originalFilename}</p>
              <p className="text-sm text-muted-foreground">
                {(resume.fileSizeBytes / 1024).toFixed(0)} KB · uploaded{" "}
                {resume.uploadedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                {all.length > 1 ? ` · ${all.length} on file` : ""}
              </p>
            </div>
            <DeleteResume resumeId={resume.id} fileName={resume.originalFilename} />
          </div>

          {analysis?.looksUnreadable && (
            <div className="mb-6 flex gap-3 rounded-2xl border border-destructive/30 bg-destructive/8 p-5">
              <CircleAlert className="size-5 shrink-0 text-destructive" />
              <div>
                <p className="font-semibold text-destructive">An ATS cannot read this file</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  We got almost no text out of it, which means it is a scan or an image-only export. To a real applicant tracking
                  system this CV looks blank, so it would be rejected before a person ever sees it. Export a fresh PDF from Word or
                  Google Docs and upload that.
                </p>
              </div>
            </div>
          )}

          {analysis && (
            <>
              <div className="mb-8 grid gap-4 sm:grid-cols-3">
                <StatCard label="ATS score" value={`${analysis.score}`} hint="Out of 100" />
                <StatCard
                  label="Skills found"
                  value={analysis.skills.languages.length + analysis.skills.frameworks.length + analysis.skills.tools.length}
                  hint="Named technologies a filter can match"
                />
                <StatCard label="Things to fix" value={analysis.topFixes.length} hint={analysis.topFixes.length === 0 ? "Nothing outstanding" : "Listed below"} />
              </div>

              {analysis.topFixes.length > 0 && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-3 font-semibold">Fix these first</p>
                  <ol className="space-y-3 text-sm">
                    {analysis.topFixes.map((fix, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                          {i + 1}
                        </span>
                        <span>{fix}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              <section className="mb-8 space-y-4">
                <p className="font-semibold">Every check</p>
                {analysis.groups.map((group) => (
                  <div key={group.id} className="rounded-2xl border bg-card p-5 shadow-xs">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <p className="font-medium">{group.label}</p>
                      <span className="text-sm tabular-nums text-muted-foreground">{group.score}/{group.max}</span>
                    </div>
                    <Progress value={(group.score / group.max) * 100} className="mb-4 h-1.5" />
                    <ul className="space-y-2.5">
                      {group.checks.map((check) => (
                        <li key={check.id} className="flex gap-2.5 text-sm">
                          <span
                            className={cn(
                              "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full",
                              check.passed ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-destructive/12 text-destructive",
                            )}
                          >
                            {check.passed ? <Check className="size-3" /> : <X className="size-3" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn(!check.passed && "font-medium")}>{check.label}</span>
                            {check.fix && <span className="mt-0.5 block text-muted-foreground">{check.fix}</span>}
                          </span>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{check.score}/{check.max}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>

              {(analysis.skills.languages.length > 0 || analysis.skills.frameworks.length > 0 || analysis.skills.tools.length > 0) && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-3 font-semibold">What a filter will match</p>
                  <div className="space-y-3 text-sm">
                    {(
                      [
                        ["Languages", analysis.skills.languages],
                        ["Frameworks", analysis.skills.frameworks],
                        ["Tools and platforms", analysis.skills.tools],
                        ["Concepts", analysis.skills.other],
                      ] as const
                    )
                      .filter(([, list]) => list.length > 0)
                      .map(([label, list]) => (
                        <div key={label}>
                          <p className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {list.map((s) => <Badge key={s} variant="secondary" className="rounded-full font-normal">{s}</Badge>)}
                          </div>
                        </div>
                      ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* The judgement layer. Absent by design when the AI was not used. */}
          {insights ? (
            <>
              {insights.strengths.length > 0 && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-3 flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary" /> What is strong here</p>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {insights.strengths.map((s, i) => <li key={i} className="flex gap-2"><span aria-hidden>·</span><span>{s}</span></li>)}
                  </ul>
                </section>
              )}

              {insights.rewrites.length > 0 && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-4 font-semibold">Rewrite these lines</p>
                  <ul className="space-y-4">
                    {insights.rewrites.map((r, i) => (
                      <li key={i} className="space-y-2 text-sm">
                        <p className="rounded-xl border bg-muted/30 p-3 text-muted-foreground line-through decoration-destructive/40">{r.before}</p>
                        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3">{r.after}</p>
                        {r.why && <p className="text-xs text-muted-foreground">{r.why}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {insights.roleFit.length > 0 && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-1 font-semibold">Roles you could apply for now</p>
                  <p className="mb-4 text-sm text-muted-foreground">Based on what this CV actually shows, not on what you might learn next.</p>
                  <ul className="space-y-4">
                    {insights.roleFit.map((role, i) => (
                      <li key={i}>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="font-medium">{role.role}</p>
                          <span className="text-sm tabular-nums text-muted-foreground">{Math.round(role.fitPercent)}% fit</span>
                        </div>
                        <Progress value={role.fitPercent} className="h-1.5" />
                        {role.whyItFits && <p className="mt-2 text-sm text-muted-foreground">{role.whyItFits}</p>}
                        {role.missing.length > 0 && (
                          <p className="mt-1.5 text-sm">
                            <span className="font-medium">Missing for this role: </span>
                            <span className="text-muted-foreground">{role.missing.join(", ")}</span>
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {insights.skillsToAdd.length > 0 && (
                <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-4 font-semibold">Worth learning next</p>
                  <ul className="space-y-4 text-sm">
                    {insights.skillsToAdd.map((s, i) => (
                      <li key={i}>
                        <p className="font-medium">{s.skill}</p>
                        {s.whyNow && <p className="mt-0.5 text-muted-foreground">{s.whyNow}</p>}
                        {s.firstStep && <p className="mt-1"><span className="font-medium">Start by: </span><span className="text-muted-foreground">{s.firstStep}</span></p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <section className="mb-8 rounded-2xl border border-dashed bg-muted/20 p-5">
              <p className="font-semibold">Deeper review not run</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {resume.aiConsent
                  ? "The AI reviewer was unavailable when this CV was uploaded, so you have the mechanical score only. Upload it again later for bullet rewrites, role fit and what to learn next."
                  : "The score above is everything we can work out on our own servers. For bullet rewrites, honest role-fit estimates and a learning plan, allow the AI to read your CV — and upload it again."}
              </p>
              {!resume.aiConsent && (
                <div className="mt-4 flex items-center gap-3">
                  <ConsentToggle resumeId={resume.id} consented={resume.aiConsent} disabled={!aiEnabled} />
                  <span className="text-sm">
                    {aiEnabled ? "Let the AI read my CV" : "AI review is offline right now"}
                  </span>
                </div>
              )}
            </section>
          )}

          {resume.aiConsent && (
            <section className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 shadow-xs">
              <div className="min-w-0">
                <p className="font-medium">The AI can read this CV</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  It is used to review your CV in depth and to ask you about your real projects in mock interviews. Turning this
                  off deletes everything indexed from it.
                </p>
              </div>
              <ConsentToggle resumeId={resume.id} consented={resume.aiConsent} />
            </section>
          )}

          <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
            <p className="font-semibold">Match against a job description</p>
            <p className="mt-1 mb-4 text-sm text-muted-foreground">
              Paste an advert and see which of its skills your CV names — and which it does not.
            </p>

            {jd?.comparedAt && (
              <div className="mb-5 rounded-xl border bg-muted/20 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="font-medium">Last comparison</p>
                  <span className="text-sm tabular-nums text-muted-foreground">{jd.matchPercent}% of its skills</span>
                </div>
                <Progress value={jd.matchPercent} className="mb-3 h-1.5" />
                {jd.matched.length > 0 && (
                  <p className="text-sm">
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">You have: </span>
                    <span className="text-muted-foreground">{jd.matched.join(", ")}</span>
                  </p>
                )}
                {jd.missing.length > 0 && (
                  <p className="mt-1.5 text-sm">
                    <span className="font-medium text-destructive">Not in your CV: </span>
                    <span className="text-muted-foreground">{jd.missing.join(", ")}</span>
                  </p>
                )}
                {jd.missingPhrases.length > 0 && (
                  <p className="mt-1.5 text-sm">
                    <span className="font-medium">Words it repeats that you never use: </span>
                    <span className="text-muted-foreground">{jd.missingPhrases.join(", ")}</span>
                  </p>
                )}
              </div>
            )}

            {learnThese.length > 0 && (
              <div className="mb-5 rounded-xl border border-primary/20 bg-accent/40 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <GraduationCap className="size-4 text-primary" aria-hidden />
                  <p className="font-medium">Where to learn what you are missing</p>
                </div>
                <ul className="space-y-2.5">
                  {learnThese.map(({ skill, dots }) => (
                    <li key={skill} className="text-sm">
                      <span className="font-medium">{skill}</span>
                      <span className="text-muted-foreground"> · </span>
                      {dots.map((d, i) => (
                        <span key={d.id}>
                          {i > 0 && <span className="text-muted-foreground">, </span>}
                          <Link
                            href={`/learn/${d.path.slug}/${d.order}`}
                            className="underline underline-offset-4 hover:text-primary"
                          >
                            {d.title}
                          </Link>
                          {d.isFree && (
                            <Badge variant="secondary" className="ml-1.5 align-middle text-[10px]">
                              Free
                            </Badge>
                          )}
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <JdCompare resumeId={resume.id} />
          </section>

          <ResumeUpload replaceId={resume.id} aiAvailable={aiEnabled} />
        </>
      )}
    </div>
  );
}
