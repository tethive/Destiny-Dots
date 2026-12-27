"use client";

import { useTransition } from "react";
import { Loader2, Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startDrill } from "@/server/actions/prep";

/** Starts a revision paper built from the student's own history. */
export function DrillButton({
  kind,
  label,
  variant = "default",
}: {
  kind: "weak" | "bookmarked" | "mistakes";
  label: string;
  variant?: "default" | "outline" | "secondary";
}) {
  const [pending, start] = useTransition();

  return (
    <Button
      variant={variant}
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          // On success this redirects, so nothing after it runs.
          const result = await startDrill({ kind, questionCount: 15, durationMinutes: 15 });
          if (result && !result.ok) toast.error(result.error);
        })
      }
    >
      {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Repeat className="mr-2 size-4" />}
      {label}
    </Button>
  );
}
