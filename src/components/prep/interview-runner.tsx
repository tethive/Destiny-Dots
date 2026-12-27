"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send, Timer } from "lucide-react";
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
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { endInterview, quitInterview, submitAnswer } from "@/server/actions/prep";

export type Turn = { role: "INTERVIEWER" | "CANDIDATE"; content: string; stage: string | null };

function clock(seconds: number) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function InterviewRunner({
  sessionId,
  initialTurns,
  initialQuestion,
  turnNumber,
  maxQuestions,
  secondsRemaining,
  stageLabels,
}: {
  sessionId: string;
  initialTurns: Turn[];
  /** The question waiting for an answer. */
  initialQuestion: string;
  turnNumber: number;
  maxQuestions: number;
  secondsRemaining: number;
  stageLabels: Record<string, string>;
}) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>(initialTurns);
  const [question, setQuestion] = useState(initialQuestion);
  const [turn, setTurn] = useState(turnNumber);
  const [answer, setAnswer] = useState("");
  const [left, setLeft] = useState(secondsRemaining);
  const [pending, start] = useTransition();
  const spent = useRef(0);
  const finishing = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, question]);

  // Derived from a fixed deadline so a throttled background tab cannot make the
  // displayed time drift away from the expiry the server will enforce.
  useEffect(() => {
    const deadline = Date.now() + secondsRemaining * 1000;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      spent.current += 1;
      setLeft(remaining);
      if (remaining === 0) {
        clearInterval(id);
        if (!finishing.current) {
          finishing.current = true;
          toast.info("Time's up — wrapping up your round.");
          void endInterview(sessionId);
        }
      }
    };
    const id = setInterval(tick, 1000);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sessionId, secondsRemaining]);

  function send() {
    const text = answer.trim();
    if (!text) return toast.error("Write an answer first, or end the round.");

    const asked = question;
    const seconds = spent.current;
    spent.current = 0;

    start(async () => {
      // Show the candidate's answer immediately; the next question replaces the
      // thinking state when it arrives.
      setTurns((t) => [...t, { role: "CANDIDATE", content: text, stage: null }]);
      setAnswer("");
      setQuestion("");

      const result = await submitAnswer(sessionId, text, seconds);
      if (!result.ok) {
        // Put the answer back so nothing a student typed is lost.
        setTurns((t) => t.slice(0, -1));
        setAnswer(text);
        setQuestion(asked);
        toast.error(result.error);
        return;
      }
      if (result.done) {
        finishing.current = true;
        router.push(`/interview/mock/${sessionId}/report`);
        return;
      }
      setTurns((t) => [...t, { role: "INTERVIEWER", content: result.question!, stage: null }]);
      setQuestion(result.question!);
      setTurn(result.turn!);
    });
  }

  const low = left <= 120;
  const words = answer.trim() ? answer.trim().split(/\s+/).length : 0;

  return (
    <div className="mx-auto max-w-3xl">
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
              Question {Math.min(turn, maxQuestions)} of {maxQuestions}
            </span>
          </div>

          <div className="flex gap-2">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" className="rounded-full text-muted-foreground">Leave</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Abandon this round?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Nothing will be marked and no report is written. The answers you have given are deleted with the round.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep going</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void quitInterview(sessionId)}>Abandon</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="outline" className="rounded-full">End and get report</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Finish early?</AlertDialogTitle>
                  <AlertDialogDescription>
                    You will be marked on the {turn - 1} question{turn - 1 === 1 ? "" : "s"} you have answered so far. The report is
                    flagged as a partial round, so you can tell it apart from a full one later.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep going</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => {
                      finishing.current = true;
                      void endInterview(sessionId);
                    }}
                  >
                    End and mark it
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
        <Progress value={((turn - 1) / maxQuestions) * 100} className="mt-3 h-1" />
      </div>

      <ol className="space-y-4">
        {turns.map((t, i) => (
          <li key={i} className={cn("flex", t.role === "CANDIDATE" && "justify-end")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap",
                t.role === "INTERVIEWER" ? "rounded-tl-sm border bg-card shadow-xs" : "rounded-tr-sm bg-primary text-primary-foreground",
              )}
            >
              {t.role === "INTERVIEWER" && t.stage && (
                <Badge variant="secondary" className="mb-2">{stageLabels[t.stage] ?? t.stage}</Badge>
              )}
              {t.content}
            </div>
          </li>
        ))}
        {pending && !question && (
          <li className="flex">
            <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border bg-card px-4 py-3 text-sm text-muted-foreground shadow-xs">
              <Loader2 className="size-4 animate-spin" /> Thinking about your answer…
            </div>
          </li>
        )}
      </ol>
      <div ref={bottom} />

      <div className="sticky bottom-0 mt-6 -mx-4 border-t bg-background/85 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <Textarea
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
          }}
          placeholder="Answer as you would out loud. Be specific — name the technology, the number, the trade-off."
          rows={5}
          maxLength={20_000}
          disabled={pending || left === 0}
          className="resize-y"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {words > 0 ? `${words} word${words === 1 ? "" : "s"} · ` : ""}
            <kbd className="rounded border px-1">⌘</kbd>+<kbd className="rounded border px-1">↵</kbd> to send
          </p>
          <Button onClick={send} disabled={pending || left === 0 || !answer.trim()} className="rounded-full">
            {pending ? <><Loader2 className="animate-spin" /> Sending…</> : <>Send answer <Send data-icon="inline-end" /></>}
          </Button>
        </div>
      </div>
    </div>
  );
}
