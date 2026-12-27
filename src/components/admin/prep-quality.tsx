"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { resolveQuestionReport } from "@/server/actions/prep-admin";

/**
 * Closing a student's report.
 *
 * "Retire" hides the question rather than deleting it, because papers already
 * sat reference it and their review pages must keep rendering as marked.
 */
export function ResolveReport({ reportId, questionActive }: { reportId: string; questionActive: boolean }) {
  const [open, setOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [retire, setRetire] = useState(false);
  const [pending, start] = useTransition();

  const submit = (action: "RESOLVED" | "DISMISSED") =>
    start(async () => {
      const result = await resolveQuestionReport({
        reportId,
        action,
        resolution: resolution.trim() || undefined,
        retireQuestion: retire,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message ?? "Done.");
      setOpen(false);
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Review
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Close this report</DialogTitle>
          <DialogDescription>
            Accept it if the student is right, dismiss it if the question is fine. Either way they are not notified —
            this is for your own record.
          </DialogDescription>
        </DialogHeader>

        <div>
          <Label htmlFor={`res-${reportId}`} className="text-sm">
            What did you decide? <span className="text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`res-${reportId}`}
            rows={3}
            maxLength={500}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
            placeholder="For example: answer corrected from B to C."
            className="mt-1.5"
          />
        </div>

        {questionActive ? (
          <label className="flex items-start gap-2.5 rounded-xl border p-3 text-sm">
            <Checkbox checked={retire} onCheckedChange={(v) => setRetire(v === true)} className="mt-0.5" />
            <span>
              Hide this question from new papers
              <span className="block text-xs text-muted-foreground">
                Papers already sat keep the marks they were given — nothing is recalculated.
              </span>
            </span>
          </label>
        ) : (
          <p className="rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground">
            This question is already hidden from new papers.
          </p>
        )}

        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => submit("DISMISSED")}>
            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Dismiss
          </Button>
          <Button disabled={pending} onClick={() => submit("RESOLVED")}>
            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Accept and close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
