import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListChecks } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { TestStartForm } from "@/components/prep/test-start-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { db } from "@/lib/db";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { asSections, listAttempts, listCategories, SECTION_LABELS, sectionOverview } from "@/server/prep/tests";

export const metadata: Metadata = { title: "Written tests" };

export default async function TestsPage(props: PageProps<"/interview/tests">) {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview/tests");
  const sp = await props.searchParams;
  const wanted = typeof sp.category === "string" ? sp.category : undefined;

  const categories = await listCategories();
  if (categories.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Written tests" description="Timed papers drawn from our question bank." />
        <EmptyState icon={ListChecks} title="No question bank yet" description="An administrator needs to seed the test bank before papers can be generated." />
      </div>
    );
  }

  const category = categories.find((c) => c.slug === wanted) ?? categories[0];
  const [overview, attempts, companies, roles] = await Promise.all([
    sectionOverview(user.id, category.slug),
    listAttempts(user.id, 12),
    db.interviewCompany.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.interviewRole.findMany({ where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);

  const forCategory = attempts.filter((a) => a.category.slug === category.slug && a.status === "SUBMITTED");

  return (
    <div className="mx-auto max-w-4xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/interview"><ArrowLeft data-icon="inline-start" /> Interview prep</Link>
      </Button>

      <PageHeader
        title="Written tests"
        description="Build a paper, then sit it against the clock. Every question is marked with a worked explanation you can read afterwards."
      />

      {categories.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {categories.map((c) => (
            <Button key={c.id} asChild size="sm" variant={c.slug === category.slug ? "default" : "outline"} className="rounded-full">
              <Link href={`/interview/tests?category=${c.slug}`}>{c.name}</Link>
            </Button>
          ))}
        </div>
      )}

      <TestStartForm
        categorySlug={category.slug}
        sections={overview.map((s) => ({ value: s.section, label: s.label, available: s.totalQuestions }))}
        companies={companies}
        roles={roles}
      />

      {overview.some((s) => s.attempts > 0) && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold">How you are doing</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {overview
              .filter((s) => s.attempts > 0)
              .map((s) => (
                <div key={s.section} className="rounded-2xl border bg-card p-4 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">{s.label}</p>
                    <Badge variant="secondary" className="tabular-nums">{Math.round(s.bestScore)}%</Badge>
                  </div>
                  <Progress value={s.bestScore} className="mt-3 h-1.5" />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Best of {s.attempts} attempt{s.attempts === 1 ? "" : "s"} · {s.totalQuestions} questions in the bank
                  </p>
                </div>
              ))}
          </div>
        </section>
      )}

      <section className="mt-10">
        <h2 className="mb-4 text-lg font-semibold">Past papers</h2>
        {forCategory.length === 0 ? (
          <EmptyState icon={ListChecks} title="No papers sat yet" description={`Your ${category.name.toLowerCase()} attempts will appear here with a full answer review.`} />
        ) : (
          <ul className="space-y-3">
            {forCategory.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {asSections(a.sections).map((s) => SECTION_LABELS[s]).join(" + ") || a.category.name}
                    {a.difficulty ? ` · ${a.difficulty.toLowerCase()}` : ""}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {a.correctAnswers}/{a.totalQuestions} correct · {Math.round(a.accuracy)}% accuracy ·{" "}
                    {a.submittedAt?.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </p>
                </div>
                <Badge variant="secondary" className="tabular-nums">{Math.round(a.score)}%</Badge>
                <Button asChild size="sm" variant="outline" className="rounded-full">
                  <Link href={`/interview/tests/${a.id}/review`}>Review answers</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
