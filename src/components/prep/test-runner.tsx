"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Flag, Loader2, Timer } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SupportingData } from "@/components/prep/supporting-data";
import { BookmarkToggle } from "@/components/prep/bookmark-toggle";
import { ReportQuestion } from "@/components/prep/report-question";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { finishTest, saveTestProgress } from "@/server/actions/prep";

type Option = "A" | "B" | "C" | "D";

export type PaperQuestion = {
  id: string;
  section: string;
  sectionLabel: string;
  topic: string | null;
  text: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  supportingData: unknown;
  difficulty: string;
};

export type RunnerState = {
  answers: Record<string, Option>;
  markedForReview: string[];
  timeSpent: Record<string, number>;
  currentIndex: number;
};

const OPTIONS: Option[] = ["A", "B", "C", "D"];
const AUTOSAVE_MS = 15_000;

function clock(seconds: number) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function TestRunner({
  attemptId,
  questions,
  initialState,
  secondsRemaining,
  negativeMarking,
  negativeMarkValue,
  bookmarked,
}: {
  attemptId: string;
  questions: PaperQuestion[];
  initialState: RunnerState;
  /** Computed on the server from the attempt's expiry — the browser never decides this. */
  secondsRemaining: number;
  negativeMarking: boolean;
  negativeMarkValue: number;
  /** Which of this paper's questions the student has already saved. */
  bookmarked: Set<string>;
}) {
  const [answers, setAnswers] = useState<Record<string, Option>>(initialState.answers);
  const [marked, setMarked] = useState<string[]>(initialState.markedForReview);
  const [timeSpent, setTimeSpent] = useState<Record<string, number>>(initialState.timeSpent);
  const [index, setIndex] = useState(Math.min(initialState.currentIndex, Math.max(0, questions.length - 1)));
  const [left, setLeft] = useState(secondsRemaining);
  const [submitting, start] = useTransition();

  const question = questions[index];
  const answered = Object.keys(answers).length;
  const submitted = useRef(false);
  const elapsed = useRef(0);
  // Kept in a ref so the autosave and auto-submit timers always send the latest
  // answers without being torn down and rebuilt on every keystroke.
  const snapshot = useRef<RunnerState>(initialState);
  useEffect(() => {
    snapshot.current = { answers, markedForReview: marked, timeSpent, currentIndex: index };
  }, [answers, marked, timeSpent, index]);

  const submit = useCallback(
    (reason: "manual" | "timeout") => {
      if (submitted.current) return;
      submitted.current = true;
      if (reason === "timeout") toast.info("Time's up — your paper has been submitted.");
      start(async () => {
        const result = await finishTest(attemptId, snapshot.current);
        if (result && !result.ok) {
          submitted.current = false;
          toast.error(result.error);
        }
      });
    },
    [attemptId],
  );

  // The countdown is display only; the server re-checks expiry when marking.
  // It is derived from a fixed deadline rather than decremented, because a
  // background tab throttles setInterval and a decrementing counter drifts.
  useEffect(() => {
    const deadline = Date.now() + secondsRemaining * 1000;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      elapsed.current += 1;
      setLeft(remaining);
      setTimeSpent((prev) => {
        const q = questions[snapshot.current.currentIndex];
        return q ? { ...prev, [q.id]: (prev[q.id] ?? 0) + 1 } : prev;
      });
      if (remaining === 0) {
        clearInterval(id);
        submit("timeout");
      }
    };
    const id = setInterval(tick, 1000);
    // Catch up immediately when the tab comes back after being throttled.
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [questions, submit, secondsRemaining]);

  // Periodic autosave, so a closed tab or a flat battery costs nothing.
  useEffect(() => {
    const id = setInterval(() => {
      if (submitted.current) return;
      void saveTestProgress(attemptId, snapshot.current);
    }, AUTOSAVE_MS);
    return () => clearInterval(id);
  }, [attemptId]);

  // One last save when the tab goes away.
  useEffect(() => {
    const save = () => {
      if (!submitted.current) void saveTestProgress(attemptId, snapshot.current);
    };
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [attemptId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toUpperCase();
      if (OPTIONS.includes(key as Option)) setAnswers((a) => ({ ...a, [question.id]: key as Option }));
      else if (e.key === "ArrowRight") setIndex((i) => Math.min(questions.length - 1, i + 1));
      else if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [question.id, questions.length]);

  const low = left <= 60;

  return (
    <div className="mx-auto max-w-5xl">
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b bg-background/85 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold tabular-nums",
                low ? "bg-destructive/12 text-destructive" : "bg-muted",
              )}
              role="timer"
              aria-live={low ? "assertive" : "off"}
            >
              <Timer className="size-4" /> {clock(left)}
            </span>
            <span className="text-sm text-muted-foreground">
              {answered} of {questions.length} answered
            </span>
          </div>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" className="rounded-full" disabled={submitting}>
                {submitting ? <><Loader2 className="animate-spin" /> Marking…</> : "Submit paper"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Submit your paper?</AlertDialogTitle>
                <AlertDialogDescription>
                  You have answered {answered} of {questions.length} questions
                  {answered < questions.length ? `, leaving ${questions.length - answered} blank` : ""}.
                  {negativeMarking ? " Blank answers are not penalised, so leaving one is safer than guessing." : ""} You cannot change
                  your answers after this.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep working</AlertDialogCancel>
                <AlertDialogAction onClick={() => submit("manual")}>Submit and see my score</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        <Progress value={(answered / questions.length) * 100} className="mt-3 h-1" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_200px]">
        <div>
          <div className="rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="outline">Question {index + 1}</Badge>
              <Badge variant="secondary">{question.sectionLabel}</Badge>
              {question.topic && <span className="text-muted-foreground">{question.topic}</span>}
              <span className="text-muted-foreground">· {question.difficulty.toLowerCase()}</span>
              <span className="ml-auto flex items-center">
                <BookmarkToggle questionId={question.id} initial={bookmarked.has(question.id)} />
                <ReportQuestion questionId={question.id} compact />
              </span>
            </div>

            <p className="text-base leading-relaxed whitespace-pre-wrap">{question.text}</p>

            <SupportingData data={question.supportingData} />

            <div className="mt-5 space-y-2" role="radiogroup" aria-label="Answer options">
              {OPTIONS.map((letter) => {
                const label = question[`option${letter}` as "optionA"];
                const chosen = answers[question.id] === letter;
                return (
                  <button
                    key={letter}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    onClick={() => setAnswers((a) => ({ ...a, [question.id]: letter }))}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors",
                      chosen ? "border-primary bg-primary/8" : "hover:bg-muted/50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                        chosen ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                      )}
                    >
                      {letter}
                    </span>
                    <span className="whitespace-pre-wrap">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="rounded-full" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
                  <ChevronLeft data-icon="inline-start" /> Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={index >= questions.length - 1}
                  onClick={() => setIndex((i) => i + 1)}
                >
                  Next <ChevronRight data-icon="inline-end" />
                </Button>
              </div>
              <div className="flex gap-2">
                {answers[question.id] && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-full text-muted-foreground"
                    onClick={() =>
                      setAnswers((a) => {
                        const next = { ...a };
                        delete next[question.id];
                        return next;
                      })
                    }
                  >
                    Clear answer
                  </Button>
                )}
                <Button
                  variant={marked.includes(question.id) ? "secondary" : "outline"}
                  size="sm"
                  className="rounded-full"
                  onClick={() =>
                    setMarked((m) => (m.includes(question.id) ? m.filter((id) => id !== question.id) : [...m, question.id]))
                  }
                >
                  <Flag data-icon="inline-start" /> {marked.includes(question.id) ? "Marked" : "Mark for review"}
                </Button>
              </div>
            </div>
          </div>

          <p className="mt-3 text-center text-xs text-muted-foreground">
            Press <kbd className="rounded border px-1">A</kbd>–<kbd className="rounded border px-1">D</kbd> to answer and the arrow keys to move.
            {negativeMarking ? ` A wrong answer costs ${negativeMarkValue} marks; a blank costs nothing.` : " There is no negative marking on this paper."}
          </p>
        </div>

        <aside className="lg:sticky lg:top-28 lg:self-start">
          <p className="mb-2 text-sm font-medium">Paper</p>
          <div className="grid grid-cols-6 gap-1.5 lg:grid-cols-5">
            {questions.map((q, i) => {
              const isAnswered = Boolean(answers[q.id]);
              const isMarked = marked.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Question ${i + 1}${isAnswered ? ", answered" : ""}${isMarked ? ", marked for review" : ""}`}
                  aria-current={i === index}
                  className={cn(
                    "relative flex size-8 items-center justify-center rounded-lg border text-xs font-medium tabular-nums transition-colors",
                    i === index && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                    isAnswered ? "border-primary/40 bg-primary/12 text-primary" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {i + 1}
                  {isMarked && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-amber-500" />}
                </button>
              );
            })}
          </div>
          <dl className="mt-4 space-y-1.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="size-3 rounded border border-primary/40 bg-primary/12" /> Answered
            </div>
            <div className="flex items-center gap-2">
              <span className="size-3 rounded border" /> Not answered
            </div>
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-amber-500" /> Marked for review
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
