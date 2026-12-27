import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { InterviewRunner } from "@/components/prep/interview-runner";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { getInterview, STAGE_LABELS } from "@/server/prep/interviews";

export const metadata: Metadata = { title: "Interview in progress" };

export default async function MockRoundPage(props: PageProps<"/interview/mock/[id]">) {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser();
  const { id } = await props.params;

  const session = await getInterview(user.id, id);
  if (!session) notFound();
  if (session.status === "COMPLETED") redirect(`/interview/mock/${id}/report`);
  if (session.status !== "IN_PROGRESS") redirect("/interview");

  const waiting = session.answers.findLast((a) => a.answerText === null);
  // No open question means the round is mid-flight in an odd state; let the
  // report page close it out rather than showing an empty box.
  if (!waiting) redirect(`/interview/mock/${id}/report`);

  const answered = session.answers.filter((a) => a.answerText !== null).length;
  return (
    <InterviewRunner
      sessionId={session.id}
      initialTurns={session.messages
        // SYSTEM notes are for us, not for the candidate to read back.
        .filter((m) => m.role === "INTERVIEWER" || m.role === "CANDIDATE")
        .map((m) => ({ role: m.role as "INTERVIEWER" | "CANDIDATE", content: m.content, stage: m.stage }))}
      initialQuestion={waiting.questionText}
      turnNumber={answered + 1}
      maxQuestions={session.maxQuestions}
      secondsRemaining={session.secondsRemaining}
      stageLabels={STAGE_LABELS}
    />
  );
}
