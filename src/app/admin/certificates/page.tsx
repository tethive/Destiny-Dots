import type { Metadata } from "next";
import Link from "next/link";
import { Award, BadgeCheck, CircleSlash } from "lucide-react";
import { CorrectNameButton, RestoreCertificateButton, RevokeCertificateButton } from "@/components/admin/certificate-actions";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Issued certificates" };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function AdminCertificatesPage() {
  await requireAdmin();
  const [certificates, total, revoked] = await Promise.all([
    db.certificate.findMany({
      orderBy: { issuedAt: "desc" },
      take: 200,
      include: { user: { select: { id: true, email: true } }, path: { select: { slug: true } } },
    }),
    db.certificate.count(),
    db.certificate.count({ where: { NOT: { revokedAt: null } } }),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Issued certificates"
        description="Earned by completing every dot in a path. Each one carries an ID that anyone can check at /verify/<id> without signing in."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Issued" value={total.toLocaleString("en-IN")} icon={Award} />
        <StatCard label="Valid" value={(total - revoked).toLocaleString("en-IN")} icon={BadgeCheck} />
        <StatCard label="Withdrawn" value={revoked.toLocaleString("en-IN")} icon={CircleSlash} />
      </div>

      <section className="min-w-0 rounded-2xl border bg-card shadow-xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Certificate</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Path</TableHead>
                <TableHead className="text-right">Dots</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead className="pr-5 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {certificates.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-5">
                    <Link href={`/verify/${c.code}`} target="_blank" className="font-mono text-sm font-medium hover:underline">
                      {c.code}
                    </Link>
                    {c.revokedAt && (
                      <Badge variant="destructive" className="ml-2">
                        Withdrawn
                      </Badge>
                    )}
                    {c.revokeReason && <span className="block text-xs text-muted-foreground">{c.revokeReason}</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    <Link href={`/admin/users/${c.user.id}`} className="font-medium hover:underline">
                      {c.recipient}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{c.user.email}</span>
                  </TableCell>
                  {/* The stored title, not the path's current one — this is what the certificate says. */}
                  <TableCell className="max-w-56 truncate text-sm">{c.pathTitle}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.dotCount}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-muted-foreground">{day(c.issuedAt)}</TableCell>
                  <TableCell className="pr-5 text-right whitespace-nowrap">
                    <CorrectNameButton id={c.id} code={c.code} recipient={c.recipient} />
                    {c.revokedAt ? <RestoreCertificateButton id={c.id} code={c.code} /> : <RevokeCertificateButton id={c.id} code={c.code} />}
                  </TableCell>
                </TableRow>
              ))}
              {certificates.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    No certificates issued yet. One is created when a student completes every dot in a path and claims it.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
