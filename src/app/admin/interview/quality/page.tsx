import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Flag, ThumbsDown, Wand2 } from "lucide-react";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { ResolveReport } from "@/components/admin/prep-quality";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireAdmin } from "@/lib/session";
import { REPORT_REASONS, countOpenReports, listReports, questionQuality } from "@/server/prep/practice";

export const metadata: Metadata = { title: "Question quality" };

/**
 * Where the bank's faults surface.
 *
 * Two independent signals: what students told us is wrong, and what the marks
 * say is wrong. A question almost nobody gets right usually has a wrong answer
 * key; one everybody gets right is not testing anything.
 */
export default async function QualityPage(props: PageProps<"/admin/interview/quality">) {
  await requireAdmin();
  const { tab } = await props.searchParams;
  const active = typeof tab === "string" ? tab : "reports";

  const [open, reports, trick, free] = await Promise.all([
    countOpenReports(),
    listReports("OPEN"),
    questionQuality("trick"),
    questionQuality("free"),
  ]);

  return (
    <div className="mx-auto max-w-5xl">
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/admin/interview">
          <ArrowLeft className="mr-1.5 size-4" />
          Interview bank
        </Link>
      </Button>

      <PageHeader
        title="Question quality"
        description="What students have flagged, and what the marks suggest is broken. Both need a human to decide."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Open reports" value={String(open)} hint="flagged by students" icon={Flag} />
        <StatCard label="Likely wrong" value={String(trick.length)} hint="under 25% correct" icon={ThumbsDown} />
        <StatCard label="Too easy" value={String(free.length)} hint="over 97% correct" icon={Wand2} />
      </div>

      <Tabs defaultValue={active}>
        <TabsList>
          <TabsTrigger value="reports">Reports {open > 0 ? `(${open})` : ""}</TabsTrigger>
          <TabsTrigger value="trick">Likely wrong</TabsTrigger>
          <TabsTrigger value="free">Too easy</TabsTrigger>
        </TabsList>

        <TabsContent value="reports" className="mt-5">
          {reports.length === 0 ? (
            <p className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
              Nothing reported. Students can flag a question from the runner or a review page.
            </p>
          ) : (
            <ul className="space-y-3">
              {reports.map((r) => (
                <li key={r.id} className="rounded-2xl border bg-card p-5">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="destructive">{REPORT_REASONS[r.reason]}</Badge>
                    <Badge variant="secondary">{r.question.category.name}</Badge>
                    {r.question.topic ? <Badge variant="outline">{r.question.topic}</Badge> : null}
                    {!r.question.isActive ? <Badge variant="outline">already hidden</Badge> : null}
                    <span className="ml-auto text-muted-foreground">
                      {r.user.name || r.user.email} · {r.createdAt.toLocaleDateString("en-IN")}
                    </span>
                  </div>

                  <p className="font-medium">{r.question.text}</p>

                  <ul className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                    {([["A", r.question.optionA], ["B", r.question.optionB], ["C", r.question.optionC], ["D", r.question.optionD]] as const).map(
                      ([letter, text]) => (
                        <li key={letter} className={letter === r.question.correctOption ? "font-medium text-foreground" : ""}>
                          <span className="mr-1.5 font-mono text-xs">{letter}</span>
                          {text}
                          {letter === r.question.correctOption ? " ← marked correct" : ""}
                        </li>
                      ),
                    )}
                  </ul>

                  {r.note ? (
                    <blockquote className="mt-3 border-l-2 border-primary/40 pl-3 text-sm italic text-muted-foreground">
                      {r.note}
                    </blockquote>
                  ) : null}

                  <div className="mt-4 flex items-center justify-between gap-3">
                    <Button asChild variant="link" size="sm" className="h-auto p-0">
                      <Link href={`/admin/interview/questions?q=${encodeURIComponent(r.question.text.slice(0, 40))}`}>
                        Open in the bank
                      </Link>
                    </Button>
                    <ResolveReport reportId={r.id} questionActive={r.question.isActive} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        {([["trick", trick, "Fewer than a quarter of students get these right. Usually the answer key is wrong or the wording is ambiguous."], ["free", free, "Almost everyone gets these right. They take up a slot in a paper without testing anything."]] as const).map(
          ([key, rows, blurb]) => (
            <TabsContent key={key} value={key} className="mt-5">
              <p className="mb-4 text-sm text-muted-foreground">{blurb}</p>
              {rows.length === 0 ? (
                <p className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
                  Nothing here yet — a question needs at least eight answers before we judge it.
                </p>
              ) : (
                <ul className="space-y-2">
                  {rows.map((q) => (
                    <li key={q.id} className="flex items-start gap-4 rounded-xl border bg-card p-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{q.text}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {q.sectionLabel}
                          {q.topic ? ` · ${q.topic}` : ""} · {q.difficulty.toLowerCase()}
                          {q.reports > 0 ? ` · ${q.reports} report${q.reports === 1 ? "" : "s"}` : ""}
                          {!q.isActive ? " · hidden" : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`text-lg font-semibold ${key === "trick" ? "text-destructive" : ""}`}>
                          {q.accuracy}%
                        </p>
                        <p className="text-xs text-muted-foreground">of {q.attempts}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
          ),
        )}
      </Tabs>
    </div>
  );
}
