"use client";

import { useTransition } from "react";
import { Download, Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { emailMyReport } from "@/server/actions/prep";

/**
 * Taking the report away: a PDF to hand over, or a copy in the inbox.
 *
 * There is no "send to someone else" option — the email goes to the address on
 * the account and nowhere else, so this cannot be used to send mail to third
 * parties.
 */
export function ReportActions({ sessionId }: { sessionId: string }) {
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <a href={`/api/prep/report/${sessionId}/pdf`} download>
          <Download className="mr-2 size-4" />
          Download PDF
        </a>
      </Button>

      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await emailMyReport(sessionId);
            if (!result.ok) {
              toast.error(result.error);
              return;
            }
            toast.success(result.message ?? "Sent.");
          })
        }
      >
        {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Mail className="mr-2 size-4" />}
        Email it to me
      </Button>
    </div>
  );
}
