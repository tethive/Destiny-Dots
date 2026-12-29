"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, PenLine, RotateCcw, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { renameCertificateRecipient, restoreCertificate, revokeCertificate } from "@/server/actions/admin";

export function RevokeCertificateButton({ id, code }: { id: string; code: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-destructive"
      disabled={pending}
      onClick={() => {
        const reason = prompt(`Why is ${code} being withdrawn? This is shown on the public verification page.`);
        if (reason === null) return;
        start(async () => {
          const res = await revokeCertificate(id, reason);
          if (res.ok) toast.success(res.message);
          else toast.error(res.error);
          router.refresh();
        });
      }}
    >
      {pending ? <LoaderCircle className="animate-spin" /> : <ShieldX />} Withdraw
    </Button>
  );
}

export function RestoreCertificateButton({ id, code }: { id: string; code: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        confirm(`Restore ${code}? It will verify as genuine again.`) &&
        start(async () => {
          const res = await restoreCertificate(id);
          if (res.ok) toast.success(res.message);
          else toast.error(res.error);
          router.refresh();
        })
      }
    >
      {pending ? <LoaderCircle className="animate-spin" /> : <RotateCcw />} Restore
    </Button>
  );
}

export function CorrectNameButton({ id, code, recipient }: { id: string; code: string; recipient: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground"
      disabled={pending}
      onClick={() => {
        const next = prompt(`Name printed on ${code}. Latin letters only — this is what the PDF shows.`, recipient);
        if (next === null) return;
        start(async () => {
          const res = await renameCertificateRecipient(id, next);
          if (res.ok) toast.success(res.message);
          else toast.error(res.error);
          router.refresh();
        });
      }}
    >
      {pending ? <LoaderCircle className="animate-spin" /> : <PenLine />} Correct name
    </Button>
  );
}
