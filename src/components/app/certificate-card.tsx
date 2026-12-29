"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Award, Download, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { claimCertificate } from "@/server/actions/student";

type Props = {
  pathId: string;
  /** Null until the student has claimed it. */
  code: string | null;
  /** True once every dot in the path is complete. */
  ready: boolean;
  remaining: number;
  total: number;
  /** The account name, offered as the starting point for the printed name. */
  defaultName: string;
};

export function CertificateCard({ pathId, code: initialCode, ready, remaining, total, defaultName }: Props) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  if (code) {
    return (
      <div className="rounded-2xl border bg-card p-5 shadow-xs">
        <p className="flex items-center gap-2 font-semibold">
          <Award className="size-4 text-primary" /> Certificate earned
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          All {total} dots complete. Your certificate ID is <span className="font-mono break-all">{code}</span>.
        </p>
        <Button asChild className="mt-4 w-full rounded-full">
          {/* A plain anchor, not a router link: this is a file download, not a page. */}
          <a href={`/api/certificates/${code}/pdf`} download>
            <Download data-icon="inline-start" /> Download PDF
          </a>
        </Button>
        <p className="mt-3 text-center text-xs text-muted-foreground">
          Anyone can check it at <span className="font-mono">/verify/{code}</span>
        </p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="rounded-2xl border bg-card p-5 shadow-xs">
        <p className="flex items-center gap-2 font-semibold">
          <Award className="size-4 text-muted-foreground" /> Certificate
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Complete {remaining === total ? `all ${total} dots` : `the last ${remaining} ${remaining === 1 ? "dot" : "dots"}`} to earn your certificate of completion.
        </p>
      </div>
    );
  }

  return (
    <div className="border-beam">
      <div className="rounded-2xl bg-card p-5">
        <p className="flex items-center gap-2 font-semibold">
          <Award className="size-4 text-primary" /> You finished the path
        </p>
        <p className="mt-1 text-sm text-muted-foreground">All {total} dots are complete. Claim your certificate — it carries an ID anyone can verify.</p>

        <div className="mt-4 space-y-1.5">
          <Label htmlFor="certificate-name">Name on the certificate</Label>
          <Input
            id="certificate-name"
            value={name}
            maxLength={60}
            autoComplete="name"
            aria-describedby="certificate-name-help"
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          <p id="certificate-name-help" className={error ? "text-xs text-destructive" : "text-xs text-muted-foreground"} aria-live="polite">
            {error ?? "Printed exactly as written, so check the spelling. Only an admin can change it afterwards."}
          </p>
        </div>

        <Button
          className="mt-4 w-full rounded-full"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await claimCertificate(pathId, name);
              if (!res.ok) {
                setError(res.error ?? null);
                return void toast.error(res.error);
              }
              setCode(res.code ?? null);
              toast.success(res.message);
              router.refresh();
            })
          }
        >
          {pending ? <LoaderCircle className="animate-spin" /> : <Award data-icon="inline-start" />} Claim certificate
        </Button>
      </div>
    </div>
  );
}
