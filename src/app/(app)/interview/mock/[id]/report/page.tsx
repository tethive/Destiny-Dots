import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, CircleAlert, ThumbsDown, ThumbsUp, TrendingDown, TrendingUp } from "lucide-react";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { RegenerateReport } from "@/components/prep/regenerate-report";
import { ReportActions } from "@/components/prep/report-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { db } from "@/lib/db";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { getInterview, INTERVIEW_TYPE_LABELS, STAGE_LABELS, type QuestionMark } from "@/server/prep/interviews";

export const metadata: Metadata = { title: "Interview report" };

/** Turns a camelCase rubric key into something a student can read. */
function dimensionLabel(key: string) {
  return key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

export default async function InterviewReportPage(props: PageProps<"/interview/mock/[id]/report">) {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser();
  const { id } = await props.params;

  const session = await getInterview(user.id, id);
  if (!session) notFound();
  if (session.status === "IN_PROGRESS") redirect(`/interview/mock/${id}`);
  if (!session.report) redirect("/interview");

  const report = session.report;
  const scored = report.ratingBand !== "Not scored";
  const breakdown = report.questionBreakdown as unknown as QuestionMark[];
  const dimensions = Object.entries((report.dimensionScores ?? {}) as Record<string, number>);
  const strengths = report.strengths as string[];
  const weaknesses = report.weaknesses as string[];
  const plan = report.improvementPlan as string[];
  const topics = report.recommendedTopics as string[];

  const resources = report.resourceIds.length
    ? await db.resource.findMany({
        where: { id: { in: report.resourceIds } },
        select: { id: true, title: true, type: true, url: true, topics: true },
      })
    : [];

  const where = session.company?.name ?? session.customCompany;
  const what = session.role?.title ?? session.customRole;

  return (
    <div className="mx-auto max-w-3xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/interview"><ArrowLeft data-icon="inline-start" /> Interview prep</Link>
      </Button>

      <PageHeader
        title="Interview report"
        eyebrow={[INTERVIEW_TYPE_LABELS[session.type], where, what].filter(Boolean).join(" · ")}
        description={report.summary ?? undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {scored ? null : <RegenerateReport sessionId={session.id} />}
            <ReportActions sessionId={session.id} />
          </div>
        }
      />

      {!scored ? (
        <div className="mb-8 flex gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-5">
          <CircleAlert className="size-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="font-semibold text-amber-900 dark:text-amber-200">This round was not marked</p>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
              We will not put a number on your answers that we cannot justify. Your transcript is saved below exactly as you gave
              it — ask for marking again once the AI reviewer is back, and you will get the full breakdown.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-4">
            <StatCard
              label="Overall"
              value={`${Math.round(report.overallScore)}`}
              hint={report.ratingBand}
            />
            <StatCard label="Communication" value={Math.round(session.communication)} hint="Clarity and structure" />
            <StatCard label="Technical" value={Math.round(session.technical)} hint="Accuracy and depth" />
            <StatCard label="Confidence" value={Math.round(session.confidence)} hint="Conviction in your answers" />
          </div>

          {report.scoreDelta !== null && report.previousScore !== null && (
            <p className="mb-8 flex items-center gap-2 rounded-xl border bg-muted/30 p-3 text-sm">
              {report.scoreDelta >= 0 ? (
                <TrendingUp className="size-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <TrendingDown className="size-4 text-destructive" />
              )}
              <span>
                {report.scoreDelta >= 0 ? "Up" : "Down"} {Math.abs(report.scoreDelta).toFixed(1)} points from your last marked round
                ({Math.round(report.previousScore)}).
              </span>
            </p>
          )}

          {report.isPartial && (
            <p className="mb-8 rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
              This was a partial round — you answered {breakdown.filter((b) => (b.score ?? 0) > 0 || b.comment !== "No answer was given.").length} of{" "}
              {session.maxQuestions} questions. Compare it with other partial rounds rather than with a full one.
            </p>
          )}

          {dimensions.length > 0 && (
            <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
              <p className="mb-4 font-semibold">Against the rubric</p>
              <div className="space-y-3">
                {dimensions.map(([key, value]) => (
                  <div key={key}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span>{dimensionLabel(key)}</span>
                      <span className="tabular-nums text-muted-foreground">{Math.round(value)}</span>
                    </div>
                    <Progress value={value} className="h-1.5" />
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-muted-foreground">Rubric {report.rubricVersion}</p>
            </section>
          )}

          {(strengths.length > 0 || weaknesses.length > 0) && (
            <div className="mb-8 grid gap-4 sm:grid-cols-2">
              {strengths.length > 0 && (
                <section className="rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-3 flex items-center gap-2 font-semibold">
                    <ThumbsUp className="size-4 text-emerald-600 dark:text-emerald-400" /> What worked
                  </p>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {strengths.map((s, i) => <li key={i} className="flex gap-2"><span aria-hidden>·</span><span>{s}</span></li>)}
                  </ul>
                </section>
              )}
              {weaknesses.length > 0 && (
                <section className="rounded-2xl border bg-card p-5 shadow-xs">
                  <p className="mb-3 flex items-center gap-2 font-semibold">
                    <ThumbsDown className="size-4 text-amber-600 dark:text-amber-400" /> What let you down
                  </p>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {weaknesses.map((s, i) => <li key={i} className="flex gap-2"><span aria-hidden>·</span><span>{s}</span></li>)}
                  </ul>
                </section>
              )}
            </div>
          )}

          {plan.length > 0 && (
            <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
              <p className="mb-3 font-semibold">What to do before the next one</p>
              <ol className="space-y-3 text-sm">
                {plan.map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {(topics.length > 0 || resources.length > 0) && (
            <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
              <p className="mb-3 font-semibold">Worth studying</p>
              {topics.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-2">
                  {topics.map((t) => <Badge key={t} variant="outline" className="rounded-full">{t}</Badge>)}
                </div>
              )}
              {resources.length > 0 ? (
                <ul className="space-y-2">
                  {resources.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/resources?resource=${r.id}`}
                        className="group flex items-center gap-2 rounded-xl border p-3 text-sm transition-colors hover:bg-muted/50"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                        <Badge variant="secondary" className="shrink-0">{r.type.toLowerCase()}</Badge>
                        <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  We have nothing in the library on these topics yet. Search the resources page, or tell us what you would like added.
                </p>
              )}
            </section>
          )}
        </>
      )}

      <h2 className="mb-4 text-lg font-semibold">Question by question</h2>
      <ol className="space-y-4">
        {breakdown.map((item) => {
          const answer = session.answers.find((a) => a.order === item.order);
          return (
            <li key={item.order} className="rounded-2xl border bg-card p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline">Question {item.order}</Badge>
                {answer?.stage && <Badge variant="secondary">{STAGE_LABELS[answer.stage]}</Badge>}
                {item.score !== null && (
                  <span className="ml-auto rounded-full bg-muted px-2 py-0.5 font-semibold tabular-nums">{item.score}/10</span>
                )}
              </div>

              <p className="font-medium">{item.question}</p>
              <p className="mt-2 rounded-xl border bg-muted/30 p-3 text-sm whitespace-pre-wrap">
                {answer?.answerText?.trim() || <span className="text-muted-foreground">You did not answer this one.</span>}
              </p>

              {item.comment && <p className="mt-3 text-sm text-muted-foreground">{item.comment}</p>}
              {item.whatToImprove && (
                <p className="mt-2 text-sm">
                  <span className="font-medium">Do this instead: </span>
                  <span className="text-muted-foreground">{item.whatToImprove}</span>
                </p>
              )}
              {item.strongAnswerCovers && (
                <p className="mt-2 text-sm">
                  <span className="font-medium">A strong answer covers: </span>
                  <span className="text-muted-foreground">{item.strongAnswerCovers}</span>
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-8 flex flex-wrap gap-2">
        <Button asChild className="rounded-full">
          <Link href="/interview/mock">Start another round</Link>
        </Button>
        <Button asChild variant="outline" className="rounded-full">
          <Link href="/interview">Back to interview prep</Link>
        </Button>
      </div>
    </div>
  );
}
