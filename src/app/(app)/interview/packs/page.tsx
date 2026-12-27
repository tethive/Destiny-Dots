import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Package, Timer } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { PackStartButton } from "@/components/prep/pack-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { interviewPrepEnabled } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { listPacks } from "@/server/prep/practice";
import { SECTION_LABELS } from "@/server/prep/tests";
import { INTERVIEW_TYPE_LABELS } from "@/server/prep/interviews";

export const metadata: Metadata = { title: "Prep packs" };

export default async function PacksPage() {
  if (!interviewPrepEnabled) notFound();
  await requireUser("/interview/packs");
  const packs = await listPacks();

  if (packs.length === 0) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Prep packs" description="Ready-made practice for a specific company or round." />
        <EmptyState
          icon={Package}
          title="No packs yet"
          description="Packs bundle the right sections, difficulty and length for one company's process, so you don't have to guess the settings. An admin can add them from the interview bank."
          action={
            <Button asChild>
              <Link href="/interview/tests">Build your own paper</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Prep packs"
        description="Each pack is a paper someone has already set up for you — the right sections, the right length, the right level."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {packs.map((pack) => (
          <article key={pack.slug} className="flex flex-col rounded-2xl border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">{pack.name}</h2>
                {pack.tagline ? <p className="mt-0.5 text-sm text-muted-foreground">{pack.tagline}</p> : null}
              </div>
              {pack.company ? <Badge variant="secondary">{pack.company.name}</Badge> : null}
            </div>

            {pack.description ? (
              <p className="mt-3 text-sm text-muted-foreground">{pack.description}</p>
            ) : null}

            <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <Timer className="size-3.5" />
                <span>
                  {pack.questionCount} questions · {pack.durationMinutes} min
                </span>
              </div>
              {pack.negativeMarking ? <span>negative marking on</span> : <span>no negative marking</span>}
              {pack.interviewType ? (
                // "Mixed round" already ends in the word, so don't add a second one.
                <span>
                  then a{" "}
                  {INTERVIEW_TYPE_LABELS[pack.interviewType].toLowerCase().endsWith("round")
                    ? INTERVIEW_TYPE_LABELS[pack.interviewType].toLowerCase()
                    : `${INTERVIEW_TYPE_LABELS[pack.interviewType].toLowerCase()} round`}
                </span>
              ) : null}
            </dl>

            {pack.sections.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {pack.sections.map((s) => (
                  <Badge key={s} variant="outline" className="text-[10px]">
                    {SECTION_LABELS[s] ?? s}
                  </Badge>
                ))}
              </div>
            )}

            {pack.topics.length > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">Focuses on {pack.topics.join(", ")}.</p>
            )}

            <div className="mt-auto pt-5">
              <PackStartButton slug={pack.slug} name={pack.name} />
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
