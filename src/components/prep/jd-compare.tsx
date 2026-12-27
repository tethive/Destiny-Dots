"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { compareResumeToJd } from "@/server/actions/prep";

export function JdCompare({ resumeId }: { resumeId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, start] = useTransition();

  return (
    <div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste the whole job description — responsibilities, requirements, the lot."
        rows={6}
        maxLength={20_000}
      />
      <Button
        className="mt-3 rounded-full"
        disabled={pending || !text.trim()}
        onClick={() =>
          start(async () => {
            const result = await compareResumeToJd(resumeId, text);
            if (result.ok) {
              router.refresh();
            } else {
              toast.error(result.error);
            }
          })
        }
      >
        {pending ? <><Loader2 className="animate-spin" /> Comparing…</> : "Compare with my CV"}
      </Button>
      <p className="mt-2 text-xs text-muted-foreground">
        This runs on our servers by keyword matching, the same way a filter does. Nothing is sent anywhere.
      </p>
    </div>
  );
}
