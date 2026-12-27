import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Minus, X } from "lucide-react";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { SupportingData } from "@/components/prep/supporting-data";
import { BookmarkToggle } from "@/components/prep/bookmark-toggle";
import { ReportQuestion } from "@/components/prep/report-question";
import { bookmarkedIds } from "@/server/prep/practice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { asSections, getReview, SECTION_LABELS, wasAutoSubmitted } from "@/server/prep/tests";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Test review" };

const OPTIONS = ["A", "B", "C", "D"] as const;

export default async function TestReviewPage(props: PageProps<"/interview/tests/[attemptId]/review">) {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser();
  const { attemptId } = await props.params;

  const attempt = await getReview(user.id, attemptId);
  if (!attempt) notFound();

  // One query for the whole page rather than one per question.
  const saved = await bookmarkedIds(user.id, attempt.answers.map((a) => a.question.id));

  const weak = attempt.weakTopics ?? [];
  const minutes = Math.round(attempt.secondsSpent / 60);
  const blank = attempt.totalQuestions - attempt.answers.filter((a) => a.selectedOption !== null).length;

  return (
    <div className="mx-auto max-w-4xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/interview/tests"><ArrowLeft data-icon="inline-start" /> Written tests</Link>
      </Button>

      <PageHeader
        title={`${attempt.category.name} test`}
        eyebrow={asSections(attempt.sections).map((s) => SECTION_LABELS[s]).join(" + ")}
        description={
          wasAutoSubmitted(attempt)
            ? "The timer ran out, so this paper was submitted automatically with the answers you had given."
            : "Every question with the right answer and why it is right."
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-4">
        <StatCard label="Score" value={`${Math.round(attempt.score)}%`} hint={`${attempt.rawMarks} of ${attempt.maxMarks} marks`} />
        <StatCard label="Correct" value={`${attempt.correctAnswers}/${attempt.totalQuestions}`} hint={blank > 0 ? `${blank} left blank` : "Nothing left blank"} />
        <StatCard label="Accuracy" value={`${Math.round(attempt.accuracy)}%`} hint="Of the questions you answered" />
        <StatCard label="Time" value={minutes < 1 ? "<1 min" : `${minutes} min`} hint={`${attempt.durationMinutes} min allowed`} />
      </div>

      {attempt.negativeMarking && attempt.rawMarks < attempt.correctAnswers && (
        <p className="mb-6 rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
          Negative marking cost you {(attempt.correctAnswers - attempt.rawMarks).toFixed(2)} marks across{" "}
          {attempt.answers.filter((a) => a.selectedOption !== null && !a.isCorrect).length} wrong answers. In a real test, a question you
          cannot narrow down to two options is usually better left blank.
        </p>
      )}

      {weak.length > 0 && (
        <section className="mb-8 rounded-2xl border bg-card p-5 shadow-xs">
          <p className="font-semibold">Worth revising</p>
          <p className="mt-1 text-sm text-muted-foreground">You scored under 60% on these topics in this paper.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {weak.map((topic) => (
              <Badge key={topic} variant="outline" className="rounded-full">{topic}</Badge>
            ))}
          </div>
        </section>
      )}

      <h2 className="mb-4 text-lg font-semibold">Answers</h2>
      <ol className="space-y-4">
        {attempt.answers.map((answer, i) => {
          const q = answer.question;
          const skipped = answer.selectedOption === null;
          return (
            <li key={answer.id} className="rounded-2xl border bg-card p-5 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline">Question {i + 1}</Badge>
                <Badge variant="secondary">{SECTION_LABELS[q.section]}</Badge>
                {q.topic && <span className="text-muted-foreground">{q.topic}</span>}
                <span
                  className={cn(
                    "ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
                    answer.isCorrect
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                      : skipped
                        ? "bg-muted text-muted-foreground"
                        : "bg-destructive/12 text-destructive",
                  )}
                >
                  {answer.isCorrect ? <><Check className="size-3" /> Correct</> : skipped ? <><Minus className="size-3" /> Not answered</> : <><X className="size-3" /> Wrong</>}
                </span>
                <BookmarkToggle questionId={q.id} initial={saved.has(q.id)} />
                <ReportQuestion questionId={q.id} compact />
              </div>

              <p className="leading-relaxed whitespace-pre-wrap">{q.text}</p>
              <SupportingData data={q.supportingData} />

              <div className="mt-4 space-y-2">
                {OPTIONS.map((letter) => {
                  const label = q[`option${letter}` as "optionA"];
                  const isCorrect = q.correctOption === letter;
                  const isChosen = answer.selectedOption === letter;
                  return (
                    <div
                      key={letter}
                      className={cn(
                        "flex items-start gap-3 rounded-xl border p-3 text-sm",
                        isCorrect && "border-emerald-500/40 bg-emerald-500/8",
                        isChosen && !isCorrect && "border-destructive/40 bg-destructive/8",
                      )}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold">{letter}</span>
                      <span className="flex-1 whitespace-pre-wrap">{label}</span>
                      {isCorrect && <span className="shrink-0 text-xs font-medium text-emerald-700 dark:text-emerald-400">Correct answer</span>}
                      {isChosen && !isCorrect && <span className="shrink-0 text-xs font-medium text-destructive">You chose this</span>}
                    </div>
                  );
                })}
              </div>

              {q.explanation && (
                <div className="mt-4 rounded-xl border bg-muted/30 p-3">
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Why</p>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{q.explanation}</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-8 flex flex-wrap gap-2">
        <Button asChild className="rounded-full">
          <Link href="/interview/tests">Take another test</Link>
        </Button>
        <Button asChild variant="outline" className="rounded-full">
          <Link href="/interview">Back to interview prep</Link>
        </Button>
      </div>
    </div>
  );
}
