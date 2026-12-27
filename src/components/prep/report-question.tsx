"use client";

import { useState, useTransition } from "react";
import { Flag, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { reportBadQuestion } from "@/server/actions/prep";

/**
 * Telling us a question is broken.
 *
 * Students are the only people who read every question in the bank, so this is
 * our main signal that one is wrong. Kept to one tap plus an optional note:
 * ask for an essay and nobody reports anything.
 */
const REASONS = [
  { value: "WRONG_ANSWER", label: "The marked answer is wrong" },
  { value: "UNCLEAR", label: "The question is unclear or ambiguous" },
  { value: "TYPO", label: "There's a typo or formatting fault" },
  { value: "DUPLICATE", label: "I've seen this question already" },
  { value: "OFF_TOPIC", label: "It doesn't belong in this section" },
  { value: "OTHER", label: "Something else" },
] as const;

export function ReportQuestion({ questionId, compact = false }: { questionId: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]["value"]>("WRONG_ANSWER");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={compact ? "icon" : "sm"}
          aria-label="Report a problem with this question"
          title="Report a problem"
        >
          <Flag className="size-4" />
          {compact ? null : <span className="ml-2">Report</span>}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report this question</DialogTitle>
          <DialogDescription>
            This goes to an admin, not to the AI. If you&apos;re right, the question gets fixed or pulled for
            everyone — and papers already sat keep the marks they were given.
          </DialogDescription>
        </DialogHeader>

        <RadioGroup value={reason} onValueChange={(v) => setReason(v as typeof reason)} className="gap-2.5">
          {REASONS.map((r) => (
            <div key={r.value} className="flex items-center gap-2.5">
              <RadioGroupItem value={r.value} id={`${questionId}-${r.value}`} />
              <Label htmlFor={`${questionId}-${r.value}`} className="text-sm font-normal">
                {r.label}
              </Label>
            </div>
          ))}
        </RadioGroup>

        <div>
          <Label htmlFor={`${questionId}-note`} className="text-sm">
            Anything else? <span className="text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`${questionId}-note`}
            value={note}
            maxLength={500}
            rows={3}
            placeholder="For example: the answer should be C, because…"
            onChange={(e) => setNote(e.target.value)}
            className="mt-1.5"
          />
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await reportBadQuestion({ questionId, reason, note: note.trim() || undefined });
                if (!result.ok) {
                  toast.error(result.error);
                  return;
                }
                toast.success(result.message ?? "Thanks — we'll look at it.");
                setOpen(false);
                setNote("");
              })
            }
          >
            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Send report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
