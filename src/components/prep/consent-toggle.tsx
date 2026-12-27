"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { updateResumeConsent } from "@/server/actions/prep";

export function ConsentToggle({ resumeId, consented, disabled }: { resumeId: string; consented: boolean; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <Switch
      checked={consented}
      disabled={pending || disabled}
      aria-label="Let the AI read this CV"
      onCheckedChange={(next) =>
        start(async () => {
          const result = await updateResumeConsent(resumeId, next);
          if (result.ok) {
            toast.success(result.message ?? "Saved.");
            router.refresh();
          } else {
            toast.error(result.error);
          }
        })
      }
    />
  );
}
