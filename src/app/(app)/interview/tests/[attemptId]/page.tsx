import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { TestRunner } from "@/components/prep/test-runner";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { getPaper, SECTION_LABELS } from "@/server/prep/tests";
import { bookmarkedIds } from "@/server/prep/practice";

export const metadata: Metadata = { title: "Test in progress" };

export default async function TestAttemptPage(props: PageProps<"/interview/tests/[attemptId]">) {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser();
  const { attemptId } = await props.params;

  const paper = await getPaper(user.id, attemptId);
  if (!paper) notFound();
  // A submitted paper belongs on the review page, not back in the runner.
  if (paper.attempt.status !== "IN_PROGRESS") redirect(`/interview/tests/${attemptId}/review`);

  const bookmarked = await bookmarkedIds(user.id, paper.questions.map((q) => q.id));

  return (
    <TestRunner
      attemptId={paper.attempt.id}
      questions={paper.questions.map((q) => ({ ...q, sectionLabel: SECTION_LABELS[q.section] }))}
      initialState={paper.state}
      secondsRemaining={paper.secondsRemaining}
      negativeMarking={paper.attempt.negativeMarking}
      negativeMarkValue={paper.attempt.negativeMarkValue}
      bookmarked={bookmarked}
    />
  );
}
