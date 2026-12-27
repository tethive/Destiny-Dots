import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Bookmark, BrainCircuit, FileUser, ListChecks, MessagesSquare, Package, Timer, TrendingUp } from "lucide-react";
import { EmptyState, PageHeader, StatCard } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { INTERVIEW_TYPE_LABELS, listInterviews } from "@/server/prep/interviews";
import { listAttempts } from "@/server/prep/tests";
import { latestResume } from "@/server/prep/resume";
import { db } from "@/lib/db";
import { countBookmarks } from "@/server/prep/practice";
import { streak } from "@/server/prep/insights";

export const metadata: Metadata = { title: "Interview prep" };

/** What to say on the progress tile before a streak exists. */
function submittedHint(activity: number) {
  return activity > 0 ? "Charts and weak topics" : "Practise to start a streak";
}

/** A quieter card than ModuleCard, for screens that support the main three. */
function SubLink({
  href,
  icon: Icon,
  title,
  hint,
}: {
  href: string;
  icon: typeof Timer;
  title: string;
  hint: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/40"
    >
      <Icon className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function minutes(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.round(seconds / 60);
  return `${m} min`;
}

export default async function InterviewPage() {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview");

  const [attempts, interviews, resume, openTest, openInterview] = await Promise.all([
    listAttempts(user.id, 5),
    listInterviews(user.id, 5),
    latestResume(user.id),
    db.testAttempt.findFirst({
      where: { userId: user.id, status: "IN_PROGRESS", expiresAt: { gt: new Date() } },
      select: { id: true, totalQuestions: true },
    }),
    db.interviewSession.findFirst({
      where: { userId: user.id, status: "IN_PROGRESS", expiresAt: { gt: new Date() } },
      select: { id: true, maxQuestions: true },
    }),
  ]);

  const [savedCount, packCount, run] = await Promise.all([
    countBookmarks(user.id),
    db.prepPack.count({ where: { isActive: true } }),
    streak(user.id),
  ]);
  const streakHint =
    run.current > 0
      ? `${run.current}-day streak`
      : submittedHint(attempts.length + interviews.length);

  const submitted = attempts.filter((a) => a.status === "SUBMITTED");
  const completed = interviews.filter((i) => i.status === "COMPLETED" && i.overallScore > 0);
  const bestTest = submitted.length > 0 ? Math.max(...submitted.map((a) => a.score)) : null;
  const bestRound = completed.length > 0 ? Math.max(...completed.map((i) => i.overallScore)) : null;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Interview prep"
        description="Practise the three things every placement asks for: the written test, the interview itself, and a CV that gets past the filter."
      />

      {(openTest || openInterview) && (
        <div className="mb-6 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold">You have something open</p>
              <p className="text-sm text-muted-foreground">
                {openTest ? `A written test of ${openTest.totalQuestions} questions is still running.` : null}
                {openTest && openInterview ? " " : null}
                {openInterview ? `A mock interview of ${openInterview.maxQuestions} questions is waiting on your next answer.` : null}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              {openTest && (
                <Button asChild className="rounded-full">
                  <Link href={`/interview/tests/${openTest.id}`}>Resume test</Link>
                </Button>
              )}
              {openInterview && (
                <Button asChild className="rounded-full" variant={openTest ? "outline" : "default"}>
                  <Link href={`/interview/mock/${openInterview.id}`}>Resume interview</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Tests taken" value={submitted.length} hint={bestTest !== null ? `Best ${Math.round(bestTest)}%` : "No scores yet"} icon={ListChecks} />
        <StatCard label="Mock interviews" value={interviews.length} hint={bestRound !== null ? `Best ${Math.round(bestRound)}/100` : "No scores yet"} icon={MessagesSquare} />
        <StatCard
          label="CV score"
          value={resume?.atsScore != null ? `${resume.atsScore}` : "—"}
          hint={resume ? `${resume.originalFilename}` : "No CV uploaded"}
          icon={FileUser}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <ModuleCard
          href="/interview/tests"
          icon={ListChecks}
          title="Written tests"
          description="Timed aptitude, technical and HR papers with negative marking, drawn from a bank of a thousand questions."
          cta="Take a test"
        />
        <ModuleCard
          href="/interview/mock"
          icon={BrainCircuit}
          title="Mock interview"
          description="A conversational round that follows up on what you actually say, then marks you against a rubric."
          cta="Start a round"
        />
        <ModuleCard
          href="/interview/cv"
          icon={FileUser}
          title="CV review"
          description="An ATS readability score out of 100, every point explained, plus a match against any job description."
          cta={resume ? "Open your review" : "Upload your CV"}
        />
      </div>

      {/* The supporting screens: revision rather than new practice. */}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <SubLink
          href="/interview/progress"
          icon={TrendingUp}
          title="My progress"
          hint={streakHint}
        />
        <SubLink
          href="/interview/bookmarks"
          icon={Bookmark}
          title="Saved questions"
          hint={savedCount > 0 ? `${savedCount} kept for revision` : "Nothing saved yet"}
        />
        <SubLink
          href="/interview/packs"
          icon={Package}
          title="Prep packs"
          hint={packCount > 0 ? `${packCount} ready to start` : "Company-specific papers"}
        />
      </div>

      <section className="mt-10">
        <h2 className="mb-4 text-lg font-semibold">Recent activity</h2>
        {submitted.length === 0 && interviews.length === 0 ? (
          <EmptyState
            icon={Timer}
            title="Nothing practised yet"
            description="Start with a 20-question aptitude test — it takes 20 minutes and shows you where you stand."
            action={
              <Button asChild className="rounded-full">
                <Link href="/interview/tests">Take a test</Link>
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3">
            {submitted.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-xs">
                <ListChecks className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{a.category.name} test</p>
                  <p className="text-sm text-muted-foreground">
                    {a.correctAnswers}/{a.totalQuestions} correct · {Math.round(a.accuracy)}% accuracy · {minutes(a.secondsSpent)}
                  </p>
                </div>
                <Badge variant="secondary" className="tabular-nums">{Math.round(a.score)}%</Badge>
                <Button asChild size="sm" variant="ghost" className="rounded-full">
                  <Link href={`/interview/tests/${a.id}/review`}>Review</Link>
                </Button>
              </li>
            ))}
            {interviews.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-xs">
                <MessagesSquare className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {INTERVIEW_TYPE_LABELS[i.type]}
                    {i.company?.name || i.customCompany ? ` · ${i.company?.name ?? i.customCompany}` : ""}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {i._count.answers} question{i._count.answers === 1 ? "" : "s"} · {minutes(i.secondsSpent)}
                    {i.report?.isPartial ? " · partial" : ""}
                  </p>
                </div>
                <Badge variant={i.status === "COMPLETED" ? "secondary" : "outline"}>
                  {i.status === "COMPLETED" ? (i.report?.ratingBand ?? "Done") : i.status === "IN_PROGRESS" ? "In progress" : "Abandoned"}
                </Badge>
                {i.status === "COMPLETED" && (
                  <Button asChild size="sm" variant="ghost" className="rounded-full">
                    <Link href={`/interview/mock/${i.id}/report`}>Report</Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ModuleCard({
  href,
  icon: Icon,
  title,
  description,
  cta,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  cta: string;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col rounded-2xl border bg-card p-5 shadow-xs transition-shadow duration-300 hover:shadow-lg"
    >
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform duration-300 group-hover:scale-110">
        <Icon className="size-5" />
      </span>
      <p className="mt-4 font-semibold">{title}</p>
      <p className="mt-1.5 flex-1 text-sm text-muted-foreground">{description}</p>
      <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
        {cta}
        <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
      </span>
    </Link>
  );
}
