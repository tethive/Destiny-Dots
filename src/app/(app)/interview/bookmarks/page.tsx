import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bookmark, Download } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { BookmarkToggle } from "@/components/prep/bookmark-toggle";
import { DrillButton } from "@/components/prep/drill-button";
import { SupportingData } from "@/components/prep/supporting-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { listBookmarks } from "@/server/prep/practice";

export const metadata: Metadata = { title: "Saved questions" };

const LETTERS = ["A", "B", "C", "D"] as const;

export default async function BookmarksPage() {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview/bookmarks");
  const saved = await listBookmarks(user.id);

  if (saved.length === 0) {
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader title="Saved questions" description="Questions you kept to come back to." />
        <EmptyState
          icon={Bookmark}
          title="Nothing saved yet"
          description="Tap the bookmark on any question, during a test or on a review page, and it will wait for you here with its answer and explanation."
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
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Saved questions"
        description={`${saved.length} question${saved.length === 1 ? "" : "s"} kept for revision, with the answer and the working.`}
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <a href="/api/prep/export/bookmarks" download>
                <Download className="mr-2 size-4" />
                Export
              </a>
            </Button>
            <DrillButton kind="bookmarked" label="Test me on these" />
          </div>
        }
      />

      <ol className="space-y-4">
        {saved.map((q, i) => {
          const options = [q.optionA, q.optionB, q.optionC, q.optionD];
          const correctIndex = LETTERS.indexOf(q.correctOption as (typeof LETTERS)[number]);

          return (
            <li key={q.id} className="rounded-2xl border bg-card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Q{i + 1}</span>
                <Badge variant="secondary">{q.sectionLabel}</Badge>
                {q.topic ? <Badge variant="outline">{q.topic}</Badge> : null}
                <Badge variant="outline">{q.difficulty.toLowerCase()}</Badge>
                {!q.isActive ? (
                  <Badge variant="destructive" title="This question has been retired from the bank">
                    retired
                  </Badge>
                ) : null}
                <span className="ml-auto">
                  <BookmarkToggle questionId={q.id} initial />
                </span>
              </div>

              <SupportingData data={q.supportingData} />
              <p className="font-medium">{q.text}</p>

              <ul className="mt-3 space-y-1.5">
                {options.map((text, index) => (
                  <li
                    key={index}
                    className={`rounded-lg border px-3 py-2 text-sm ${
                      index === correctIndex
                        ? "border-primary/40 bg-primary/5 font-medium"
                        : "border-transparent bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    <span className="mr-2 font-mono text-xs">{LETTERS[index]}</span>
                    {text}
                    {index === correctIndex ? <span className="ml-2 text-xs text-primary">correct</span> : null}
                  </li>
                ))}
              </ul>

              {q.explanation ? (
                <div className="mt-3 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">{q.explanation}</div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
