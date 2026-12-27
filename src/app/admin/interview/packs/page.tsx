import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Package } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { BulkUpload, DeletePack, PackBadges, PackEditor, type PackRow } from "@/components/admin/prep-packs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listPacksForAdmin } from "@/server/prep/practice";
import { SECTION_LABELS } from "@/server/prep/tests";

export const metadata: Metadata = { title: "Prep packs" };

export default async function AdminPacksPage() {
  await requireAdmin();

  const [packs, companies, categories] = await Promise.all([
    listPacksForAdmin(),
    db.interviewCompany.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.testCategory.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const rows: PackRow[] = packs.map((p) => ({
    slug: p.slug,
    name: p.name,
    tagline: p.tagline,
    description: p.description,
    companyId: p.companyId,
    categorySlug: p.categorySlug,
    sections: p.sections,
    difficulties: p.difficulties,
    questionCount: p.questionCount,
    durationMinutes: p.durationMinutes,
    negativeMarking: p.negativeMarking,
    topics: p.topics,
    sortOrder: p.sortOrder,
    isActive: p.isActive,
    company: p.company,
  }));

  return (
    <div className="mx-auto max-w-5xl">
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/admin/interview">
          <ArrowLeft className="mr-1.5 size-4" />
          Interview bank
        </Link>
      </Button>

      <PageHeader
        title="Prep packs"
        description="Saved test settings a student can start in one tap. Use these for a specific company's written round, or for a themed revision set."
        actions={
          <div className="flex flex-wrap gap-2">
            <BulkUpload categories={categories} />
            <PackEditor companies={companies} />
          </div>
        }
      />

      {rows.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <Package className="mx-auto size-8 text-muted-foreground" />
          <h2 className="mt-3 font-medium">No packs yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A pack bundles the sections, difficulty, length and topics for one company&apos;s process. Students see
            them at <code className="text-xs">/interview/packs</code> and start one without choosing any settings.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((pack) => (
            <li key={pack.slug} className="rounded-2xl border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{pack.name}</h2>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{pack.slug}</code>
                  </div>
                  {pack.tagline ? <p className="mt-1 text-sm text-muted-foreground">{pack.tagline}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <PackEditor pack={pack} companies={companies} />
                  <DeletePack slug={pack.slug} name={pack.name} />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <PackBadges pack={pack} />
                {pack.sections.map((s) => (
                  <Badge key={s} variant="outline" className="text-[10px]">
                    {SECTION_LABELS[s as keyof typeof SECTION_LABELS] ?? s}
                  </Badge>
                ))}
                {pack.difficulties.length === 0 ? (
                  <Badge variant="outline" className="text-[10px]">mixed difficulty</Badge>
                ) : (
                  pack.difficulties.map((d) => (
                    <Badge key={d} variant="outline" className="text-[10px]">{d.toLowerCase()}</Badge>
                  ))
                )}
              </div>

              {pack.topics.length > 0 ? (
                <p className="mt-3 text-xs text-muted-foreground">Topics: {pack.topics.join(", ")}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
