import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CircleSlash, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/lib/site";
import { verifyCertificate } from "@/server/certificates";

export const metadata: Metadata = {
  title: "Verify a certificate",
  description: `Check whether a ${siteConfig.name} certificate of completion is genuine.`,
  // An employer checking a certificate is not a page we want indexed, and the
  // recipient's name should not turn up in search results.
  robots: { index: false, follow: false },
};

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function VerifyCertificatePage({ params }: PageProps<"/verify/[code]">) {
  const { code } = await params;
  const certificate = await verifyCertificate(decodeURIComponent(code).toUpperCase());

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-16 sm:py-24">
      <div className="rounded-3xl border bg-card p-6 shadow-xs sm:p-10">
        {!certificate ? (
          <>
            <SearchX className="size-10 text-muted-foreground" />
            <h1 className="mt-5 text-2xl font-semibold tracking-tight">No certificate with that ID</h1>
            <p className="mt-2 text-muted-foreground">
              Nothing here matches <span className="font-mono break-all">{decodeURIComponent(code)}</span>. Check the ID printed on the certificate — it looks like
              <span className="font-mono"> DD-2026-7FQ3K2</span>.
            </p>
          </>
        ) : certificate.revokedAt ? (
          <>
            <CircleSlash className="size-10 text-destructive" />
            <h1 className="mt-5 text-2xl font-semibold tracking-tight">This certificate was withdrawn</h1>
            <p className="mt-2 text-muted-foreground">
              It was issued on {day(certificate.issuedAt)} and withdrawn on {day(certificate.revokedAt)}. It should not be treated as valid.
              {certificate.revokeReason ? ` Reason given: ${certificate.revokeReason}.` : ""}
            </p>
          </>
        ) : (
          <>
            <BadgeCheck className="size-10 text-primary" />
            <h1 className="mt-5 text-2xl font-semibold tracking-tight">This certificate is genuine</h1>
            <p className="mt-2 text-muted-foreground">Issued by {siteConfig.name} and still valid.</p>
            <dl className="mt-7 space-y-4 border-t pt-6 text-sm">
              <div>
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">Awarded to</dt>
                <dd className="mt-1 text-lg font-medium">{certificate.recipient}</dd>
              </div>
              <div>
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">Career path</dt>
                <dd className="mt-1 text-lg font-medium">{certificate.pathTitle}</dd>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-xs tracking-wide text-muted-foreground uppercase">Milestones completed</dt>
                  <dd className="mt-1 tabular-nums">All {certificate.dotCount}</dd>
                </div>
                <div>
                  <dt className="text-xs tracking-wide text-muted-foreground uppercase">Issued on</dt>
                  <dd className="mt-1">{day(certificate.issuedAt)}</dd>
                </div>
              </div>
              <div>
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">Certificate ID</dt>
                <dd className="mt-1 font-mono break-all">{certificate.code}</dd>
              </div>
            </dl>
            <p className="mt-6 border-t pt-5 text-xs text-muted-foreground">
              A {siteConfig.name} certificate records that every milestone in a career path was completed. It is not an examination result and is not
              accredited by any external body.
            </p>
          </>
        )}
        <Button asChild variant="outline" className="mt-8 rounded-full">
          <Link href="/">Go to {siteConfig.name}</Link>
        </Button>
      </div>
    </div>
  );
}
