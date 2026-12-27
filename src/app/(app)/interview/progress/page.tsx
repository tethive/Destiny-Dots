import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Download, Flame, Target, TrendingUp } from "lucide-react";
import { EmptyState, PageHeader, StatCard } from "@/components/app/page-header";
import { ScoreTrendChart, SectionAccuracyChart } from "@/components/prep/progress-charts";
import { DrillButton } from "@/components/prep/drill-button";
import { StreakCalendar } from "@/components/prep/streak-calendar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import {
  dotsForTopics,
  overview,
  resourcesForTopics,
  scoreTrend,
  sectionStats,
  streak,
  strongTopics,
  weakTopics,
} from "@/server/prep/insights";

export const metadata: Metadata = { title: "My progress" };

export default async function ProgressPage() {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview/progress");

  const [stats, trend, sections, weak, strong, run] = await Promise.all([
    overview(user.id),
    scoreTrend(user.id),
    sectionStats(user.id),
    weakTopics(user.id),
    strongTopics(user.id),
    streak(user.id),
  ]);

  const weakNames = weak.map((w) => w.topic);
  const [resources, dots] = await Promise.all([resourcesForTopics(weakNames), dotsForTopics(weakNames)]);

  if (stats.tests === 0 && stats.interviews === 0) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="My progress" description="Where you are getting better, and what still needs work." />
        <EmptyState
          icon={TrendingUp}
          title="Nothing to chart yet"
          description="Sit a written test or run a mock interview and your scores, accuracy and weak topics will show up here."
          action={
            <Button asChild>
              <Link href="/interview/tests">Take a test</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="My progress"
        description="Where you are getting better, and what still needs work. Everything here comes from papers you have finished."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/api/prep/export/tests" download>
              <Download className="mr-2 size-4" />
              Export CSV
            </a>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Tests taken" value={String(stats.tests)} hint={`${stats.questionsAnswered} questions answered`} icon={Target} />
        <StatCard label="Best score" value={`${stats.bestPercentage}%`} hint={`${stats.averagePercentage}% average`} icon={TrendingUp} />
        <StatCard label="Mock rounds" value={String(stats.interviews)} hint={stats.interviews ? "marked rounds" : "none yet"} icon={ArrowRight} />
        <StatCard
          label="Current streak"
          value={run.current === 0 ? "—" : `${run.current} day${run.current === 1 ? "" : "s"}`}
          hint={run.longest > 0 ? `longest ${run.longest}` : "practise today to start one"}
          icon={Flame}
        />
      </div>

      {trend.length > 1 && (
        <section className="mt-8 rounded-2xl border bg-card p-5">
          <h2 className="text-base font-semibold">Score over time</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            The solid line is your score after negative marking. The dashed line is raw accuracy — how many you got
            right, ignoring the penalty.
          </p>
          <ScoreTrendChart data={trend} />
        </section>
      )}

      <section className="mt-6 grid gap-6 lg:grid-cols-2">
        {sections.length > 0 && (
          <div className="rounded-2xl border bg-card p-5">
            <h2 className="text-base font-semibold">Accuracy by section</h2>
            <p className="mb-4 text-sm text-muted-foreground">Across every paper you have finished.</p>
            <SectionAccuracyChart data={sections} />
            <ul className="mt-4 space-y-1.5 text-xs text-muted-foreground">
              {sections.map((s) => (
                <li key={s.section} className="flex justify-between">
                  <span>{s.label}</span>
                  <span>
                    {s.correct}/{s.attempted}
                    {/* Dwell time is browser-measured; a keyboard run can legitimately be 0. */}
                    {s.medianSeconds > 0 ? ` · about ${s.medianSeconds}s a question` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-2xl border bg-card p-5">
          <h2 className="text-base font-semibold">Your practice days</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {run.practisedToday
              ? "You have practised today."
              : "Nothing yet today — a streak only grows on days you finish something."}
          </p>
          <StreakCalendar activeDays={run.activeDays} />
        </div>
      </section>

      {weak.length > 0 && (
        <section className="mt-6 rounded-2xl border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">What to revise</h2>
              <p className="text-sm text-muted-foreground">
                Topics where you are below 60%, with at least three answers behind the figure.
              </p>
            </div>
            <DrillButton kind="weak" label="Drill these topics" />
          </div>

          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {weak.map((t) => (
              <li key={t.topic} className="flex items-center justify-between rounded-xl border bg-background px-3 py-2">
                <span className="text-sm">{t.topic}</span>
                <Badge variant={t.accuracy < 35 ? "destructive" : "secondary"}>
                  {t.accuracy}% of {t.attempted}
                </Badge>
              </li>
            ))}
          </ul>

          {(resources.length > 0 || dots.length > 0) && (
            <div className="mt-5 border-t pt-4">
              <h3 className="text-sm font-medium">Where to learn these</h3>
              <ul className="mt-2 space-y-1.5">
                {dots.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/resources/${d.path.domainTag}/${d.path.slug}`}
                      className="text-sm text-primary hover:underline"
                    >
                      {d.title}
                    </Link>
                    <span className="ml-2 text-xs text-muted-foreground">in {d.path.title}</span>
                  </li>
                ))}
                {resources.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <Link href={`/resources#${r.id}`} className="text-sm text-primary hover:underline">
                      {r.title}
                    </Link>
                    {r.duration ? <span className="text-xs text-muted-foreground">{r.duration}</span> : null}
                    {r.isPremium ? <Badge variant="outline" className="text-[10px]">Pro</Badge> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {strong.length > 0 && (
        <section className="mt-6 rounded-2xl border bg-card p-5">
          <h2 className="text-base font-semibold">Solid ground</h2>
          <p className="mb-3 text-sm text-muted-foreground">At or above 80%. Worth a quick refresh before a test, not a rebuild.</p>
          <div className="flex flex-wrap gap-2">
            {strong.map((t) => (
              <Badge key={t.topic} variant="secondary">
                {t.topic} · {t.accuracy}%
              </Badge>
            ))}
          </div>
        </section>
      )}

      <section className="mt-6 flex flex-wrap gap-3">
        <DrillButton kind="mistakes" label="Redo questions I got wrong" variant="outline" />
        <DrillButton kind="bookmarked" label="Test me on my bookmarks" variant="outline" />
      </section>
    </div>
  );
}
