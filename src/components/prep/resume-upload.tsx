"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useUpload } from "@/components/uploads/use-upload";
import { completeResumeUpload } from "@/server/actions/prep";

export function ResumeUpload({ replaceId, aiAvailable }: { replaceId?: string | null; aiAvailable: boolean }) {
  const router = useRouter();
  const { upload, progress } = useUpload();
  const [consent, setConsent] = useState(false);
  const [parsing, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const busy = progress !== null || parsing;

  async function pick(file: File) {
    if (file.size > 5 * 1024 * 1024) return toast.error("CVs must be under 5 MB. Export a fresh PDF rather than a scan.");
    try {
      const stored = await upload(file, "resume");
      start(async () => {
        const result = await completeResumeUpload({
          fileKey: stored.key,
          originalFilename: stored.name,
          mime: stored.mime,
          fileSizeBytes: stored.size,
          aiConsent: consent,
          replaceId: replaceId ?? null,
        });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("CV reviewed.");
        router.refresh();
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed.");
    }
  }

  return (
    <div className="rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
      <p className="font-semibold">{replaceId ? "Replace your CV" : "Upload your CV"}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        A PDF or Word (.docx) file, under 5 MB. Export it rather than scanning it — an ATS cannot read a picture of a page, and
        neither can we.
      </p>

      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border bg-muted/20 p-3">
        <Checkbox
          id="ai-consent"
          checked={consent}
          onCheckedChange={(v) => setConsent(v === true)}
          disabled={!aiAvailable || busy}
          className="mt-0.5"
        />
        <span className="text-sm">
          <Label htmlFor="ai-consent" className="cursor-pointer font-medium">Let the AI read my CV</Label>
          <span className="mt-1 block text-muted-foreground">
            {aiAvailable
              ? "Your CV text is sent to Google Gemini so it can be structured, reviewed in depth, and used to ask you about your real projects in mock interviews. Without this, your CV is still scored for ATS readiness — that part runs on our own servers and nothing leaves them. You can change your mind at any time, and turning it off deletes what was indexed."
              : "AI review is unavailable right now, so your CV will be scored for ATS readiness only. That part runs entirely on our servers."}
          </span>
        </span>
      </label>

      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void pick(file);
        }}
      />

      <Button onClick={() => input.current?.click()} disabled={busy} size="lg" className="mt-4 w-full rounded-full">
        {progress !== null ? (
          <><Loader2 className="animate-spin" /> Uploading {progress}%</>
        ) : parsing ? (
          <><Loader2 className="animate-spin" /> Reading and scoring your CV…</>
        ) : (
          <><Upload data-icon="inline-start" /> Choose a file</>
        )}
      </Button>

      {progress !== null && <Progress value={progress} className="mt-3 h-1" />}
    </div>
  );
}
