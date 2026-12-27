"use client";

import { useOptimistic, useTransition } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleQuestionBookmark } from "@/server/actions/prep";

/**
 * Saving a question.
 *
 * Optimistic, because during a timed paper a student should not wait on the
 * network to see that a tap registered. If the call fails the icon snaps back
 * when the transition ends and a toast says why.
 */
export function BookmarkToggle({
  questionId,
  initial,
  showLabel = false,
}: {
  questionId: string;
  initial: boolean;
  showLabel?: boolean;
}) {
  const [pending, start] = useTransition();
  const [saved, setSaved] = useOptimistic(initial);

  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? "sm" : "icon"}
      disabled={pending}
      aria-pressed={saved}
      aria-label={saved ? "Remove bookmark" : "Save this question"}
      title={saved ? "Saved — tap to remove" : "Save for later"}
      onClick={() =>
        start(async () => {
          setSaved(!saved);
          const result = await toggleQuestionBookmark(questionId);
          if (!result.ok) toast.error(result.error);
        })
      }
    >
      {saved ? <BookmarkCheck className="size-4 text-primary" /> : <Bookmark className="size-4" />}
      {showLabel ? <span className="ml-2">{saved ? "Saved" : "Save"}</span> : null}
    </Button>
  );
}
