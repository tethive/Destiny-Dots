import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { InterviewStartForm } from "@/components/prep/interview-start-form";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai";
import { db } from "@/lib/db";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Mock interview" };

export default async function MockSetupPage() {
  if (!interviewPrepEnabled) notFound();
  const user = await requireUser("/interview/mock");

  const open = await db.interviewSession.findFirst({
    where: { userId: user.id, status: "IN_PROGRESS", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  // Only one round at a time, so send them back to the one they left.
  if (open) redirect(`/interview/mock/${open.id}`);

  const [companies, roles, resumes, prefs] = await Promise.all([
    db.interviewCompany.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.interviewRole.findMany({ where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    db.resumeUpload.findMany({
      where: { userId: user.id },
      orderBy: { uploadedAt: "desc" },
      select: { id: true, originalFilename: true, aiConsent: true },
    }),
    db.interviewPreference.findUnique({ where: { userId: user.id } }),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2 rounded-full">
        <Link href="/interview"><ArrowLeft data-icon="inline-start" /> Interview prep</Link>
      </Button>

      <PageHeader
        title="Mock interview"
        description="A round that reads what you say and follows up on it, then marks you on content and reasoning — not on how long you talked."
      />

      <InterviewStartForm
        companies={companies.map((c) => ({ id: c.id, label: c.name }))}
        roles={roles.map((r) => ({ id: r.id, label: r.title }))}
        resumes={resumes.map((r) => ({ id: r.id, label: r.originalFilename, consented: r.aiConsent }))}
        defaults={
          prefs
            ? {
                type: prefs.interviewType,
                companyId: prefs.companyId,
                customCompany: prefs.customCompany,
                roleId: prefs.roleId,
                customRole: prefs.customRole,
                experience: prefs.experience,
                difficulty: prefs.difficulty,
                questionCount: prefs.questionCount,
                durationMinutes: prefs.durationMinutes,
              }
            : null
        }
        aiAvailable={aiEnabled}
      />
    </div>
  );
}
