import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DeletePrepRow, TestQuestionEditor } from "@/components/admin/prep-editors";
import { FilterSelect } from "@/components/app/filter-select";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { SECTION_LABELS } from "@/server/prep/tests";

export const metadata: Metadata = { title: "Written-test bank" };

const PER_PAGE = 50;

export default async function AdminTestBankPage(props: PageProps<"/admin/interview/questions">) {
  await requireAdmin();
  const sp = await props.searchParams;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

  const q = str(sp.q);
  const section = str(sp.section);
  const difficulty = str(sp.difficulty);
  const categorySlug = str(sp.category);
  const status = str(sp.status);
  const page = Math.max(1, Number(str(sp.page) ?? 1) || 1);

  const categories = await db.testCategory.findMany({ orderBy: { order: "asc" }, select: { id: true, name: true, slug: true } });

  const where: Prisma.TestQuestionWhereInput = {
    ...(q ? { OR: [{ text: { contains: q, mode: "insensitive" } }, { topic: { contains: q, mode: "insensitive" } }] } : {}),
    ...(section && section in SECTION_LABELS ? { section: section as never } : {}),
    ...(difficulty ? { difficulty: difficulty as never } : {}),
    ...(categorySlug ? { category: { slug: categorySlug } } : {}),
    ...(status === "hidden" ? { isActive: false } : status === "live" ? { isActive: true } : {}),
  };

  // Count and page in Postgres — the bank runs to thousands of rows.
  const [total, questions] = await Promise.all([
    db.testQuestion.count({ where }),
    db.testQuestion.findMany({
      where,
      orderBy: [{ section: "asc" }, { difficulty: "asc" }, { createdAt: "asc" }],
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      include: { category: { select: { name: true } }, _count: { select: { answers: true } } },
    }),
  ]);

  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const params = (next: Record<string, string | undefined>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ q, section, difficulty, category: categorySlug, status, ...next })) {
      if (value) search.set(key, value);
    }
    const qs = search.toString();
    return `/admin/interview/questions${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/admin/interview"><ArrowLeft data-icon="inline-start" /> Interview bank</Link>
      </Button>

      <PageHeader
        title="Written-test bank"
        description={`${total.toLocaleString("en-IN")} question${total === 1 ? "" : "s"} matching these filters. A question used in a past paper is retired rather than deleted, so a student's review never changes.`}
        actions={<TestQuestionEditor categories={categories} />}
      />

      <form className="mb-4 flex flex-wrap gap-2" action="/admin/interview/questions">
        <Input name="q" defaultValue={q} placeholder="Search question text or topic…" className="w-full sm:max-w-xs" />
        {section && <input type="hidden" name="section" value={section} />}
        {difficulty && <input type="hidden" name="difficulty" value={difficulty} />}
        {categorySlug && <input type="hidden" name="category" value={categorySlug} />}
        {status && <input type="hidden" name="status" value={status} />}
        <Button type="submit" variant="outline" className="rounded-full">Search</Button>
      </form>

      <div className="mb-6 flex flex-wrap gap-2">
        <FilterSelect param="category" placeholder="All categories" value={categorySlug} options={categories.map((c) => ({ value: c.slug, label: c.name }))} />
        <FilterSelect param="section" placeholder="All sections" value={section} options={Object.entries(SECTION_LABELS).map(([value, label]) => ({ value, label }))} />
        <FilterSelect
          param="difficulty"
          placeholder="Any level"
          value={difficulty}
          options={[{ value: "EASY", label: "Easy" }, { value: "MEDIUM", label: "Medium" }, { value: "HARD", label: "Hard" }]}
        />
        <FilterSelect
          param="status"
          placeholder="Live and hidden"
          value={status}
          options={[{ value: "live", label: "Live only" }, { value: "hidden", label: "Hidden only" }]}
        />
      </div>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Question</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Topic</TableHead>
                <TableHead>Level</TableHead>
                <TableHead className="text-right">Answer</TableHead>
                <TableHead className="text-right">Used</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {questions.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">Nothing matches those filters.</TableCell></TableRow>
              )}
              {questions.map((question) => (
                <TableRow key={question.id}>
                  <TableCell className="max-w-sm pl-5">
                    <p className="truncate font-medium">{question.text}</p>
                    {question.isSample && <Badge variant="outline" className="mt-1">Sample</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{SECTION_LABELS[question.section]}</TableCell>
                  <TableCell className="text-muted-foreground">{question.topic ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{question.difficulty.toLowerCase()}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{question.correctOption}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{question._count.answers}</TableCell>
                  <TableCell><Badge variant={question.isActive ? "secondary" : "outline"}>{question.isActive ? "Live" : "Hidden"}</Badge></TableCell>
                  <TableCell className="pr-5">
                    <div className="flex justify-end">
                      <TestQuestionEditor question={question} categories={categories} />
                      <DeletePrepRow id={question.id} kind="test-question" name={question.text.slice(0, 40)} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {pages > 1 && (
        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </p>
          <div className="flex gap-2">
            <Button asChild={page > 1} variant="outline" size="sm" className="rounded-full" disabled={page <= 1}>
              {page > 1 ? <Link href={params({ page: String(page - 1) })}>Previous</Link> : <span>Previous</span>}
            </Button>
            <Button asChild={page < pages} variant="outline" size="sm" className="rounded-full" disabled={page >= pages}>
              {page < pages ? <Link href={params({ page: String(page + 1) })}>Next</Link> : <span>Next</span>}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
