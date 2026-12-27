"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { regenerateReport } from "@/server/actions/prep";

/** Asks for a real score after a round was closed without the AI reviewer. */
export function RegenerateReport({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <Button
      variant="outline"
      className="rounded-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await regenerateReport(sessionId);
          if (result.ok) {
            toast.success(result.message ?? "Report updated.");
            router.refresh();
          } else {
            toast.error(result.error);
          }
        })
      }
    >
      {pending ? <><Loader2 className="animate-spin" /> Marking your answers…</> : <><RefreshCw data-icon="inline-start" /> Try marking it now</>}
    </Button>
  );
}
