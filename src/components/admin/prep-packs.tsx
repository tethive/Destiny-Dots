"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { bulkUploadQuestions, deletePrepPack, savePrepPack } from "@/server/actions/prep-admin";

const SECTIONS = [
  ["QUANTITATIVE", "Quantitative"], ["LOGICAL", "Logical"], ["VERBAL", "Verbal"],
  ["DATA_INTERPRETATION", "Data interpretation"], ["TECHNICAL", "Technical"], ["HR", "HR"], ["GENERAL", "General"],
] as const;
const LEVELS = [["EASY", "Easy"], ["MEDIUM", "Medium"], ["HARD", "Hard"]] as const;

export type PackRow = {
  slug: string; name: string; tagline: string | null; description: string | null;
  companyId: string | null; categorySlug: string; sections: string[]; difficulties: string[];
  questionCount: number; durationMinutes: number; negativeMarking: boolean;
  topics: string[]; sortOrder: number; isActive: boolean;
  company: { id: string; name: string } | null;
};

export function PackEditor({ pack, companies }: { pack?: PackRow; companies: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [form, setForm] = useState({
    slug: pack?.slug ?? "",
    name: pack?.name ?? "",
    tagline: pack?.tagline ?? "",
    description: pack?.description ?? "",
    companyId: pack?.companyId ?? "",
    sections: new Set<string>(pack?.sections ?? ["QUANTITATIVE"]),
    difficulties: new Set<string>(pack?.difficulties ?? []),
    questionCount: pack?.questionCount ?? 20,
    durationMinutes: pack?.durationMinutes ?? 20,
    negativeMarking: pack?.negativeMarking ?? true,
    topics: (pack?.topics ?? []).join(", "),
    sortOrder: pack?.sortOrder ?? 0,
    isActive: pack?.isActive ?? true,
  });

  const toggle = (key: "sections" | "difficulties", value: string) =>
    setForm((f) => {
      const next = new Set(f[key]);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return { ...f, [key]: next };
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {pack ? (
          <Button variant="outline" size="sm">Edit</Button>
        ) : (
          <Button size="sm"><Plus className="mr-1.5 size-4" />New pack</Button>
        )}
      </DialogTrigger>

      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{pack ? "Edit pack" : "New prep pack"}</DialogTitle>
          <DialogDescription>
            A pack is a saved set of test settings. Students start it in one tap instead of guessing the right
            sections and length for a company.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pack-name">Name</Label>
              <Input id="pack-name" value={form.name} maxLength={80}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="TCS NQT aptitude" />
            </div>
            <div>
              <Label htmlFor="pack-slug">Slug</Label>
              <Input id="pack-slug" value={form.slug} maxLength={60} disabled={Boolean(pack)}
                onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))} placeholder="tcs-nqt" />
            </div>
          </div>

          <div>
            <Label htmlFor="pack-tagline">Tagline</Label>
            <Input id="pack-tagline" value={form.tagline} maxLength={140}
              onChange={(e) => setForm((f) => ({ ...f, tagline: e.target.value }))}
              placeholder="The written round, timed exactly as they run it" />
          </div>

          <div>
            <Label htmlFor="pack-desc">Description</Label>
            <Textarea id="pack-desc" rows={3} value={form.description} maxLength={1000}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          </div>

          <div>
            <Label htmlFor="pack-company">Company</Label>
            <select id="pack-company" value={form.companyId}
              onChange={(e) => setForm((f) => ({ ...f, companyId: e.target.value }))}
              className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm">
              <option value="">No specific company</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <fieldset>
            <legend className="text-sm font-medium">Sections</legend>
            <div className="mt-2 flex flex-wrap gap-3">
              {SECTIONS.map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={form.sections.has(value)} onCheckedChange={() => toggle("sections", value)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium">Difficulty</legend>
            <p className="text-xs text-muted-foreground">Leave all unticked for a mixed paper.</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {LEVELS.map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={form.difficulties.has(value)} onCheckedChange={() => toggle("difficulties", value)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="pack-count">Questions</Label>
              <Input id="pack-count" type="number" min={5} max={50} value={form.questionCount}
                onChange={(e) => setForm((f) => ({ ...f, questionCount: Number(e.target.value) }))} />
            </div>
            <div>
              <Label htmlFor="pack-mins">Minutes</Label>
              <Input id="pack-mins" type="number" min={5} max={180} value={form.durationMinutes}
                onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))} />
            </div>
            <div>
              <Label htmlFor="pack-order">Order</Label>
              <Input id="pack-order" type="number" min={0} max={999} value={form.sortOrder}
                onChange={(e) => setForm((f) => ({ ...f, sortOrder: Number(e.target.value) }))} />
            </div>
          </div>

          <div>
            <Label htmlFor="pack-topics">Topics</Label>
            <Input id="pack-topics" value={form.topics}
              onChange={(e) => setForm((f) => ({ ...f, topics: e.target.value }))}
              placeholder="Percentages, Time & Work, Profit & Loss" />
            <p className="mt-1 text-xs text-muted-foreground">
              Comma separated. Must match the topic names on the questions, or the pack will find nothing.
            </p>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.negativeMarking}
                onCheckedChange={(v) => setForm((f) => ({ ...f, negativeMarking: v === true }))} />
              Negative marking
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.isActive}
                onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v === true }))} />
              Visible to students
            </label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await savePrepPack({
                  slug: form.slug.trim(),
                  name: form.name.trim(),
                  tagline: form.tagline.trim() || undefined,
                  description: form.description.trim() || undefined,
                  companyId: form.companyId || null,
                  categorySlug: pack?.categorySlug ?? "aptitude",
                  sections: [...form.sections] as never,
                  difficulties: [...form.difficulties] as never,
                  questionCount: form.questionCount,
                  durationMinutes: form.durationMinutes,
                  negativeMarking: form.negativeMarking,
                  topics: form.topics.split(",").map((t) => t.trim()).filter(Boolean),
                  sortOrder: form.sortOrder,
                  isActive: form.isActive,
                });
                if (!result.ok) { toast.error(result.error); return; }
                toast.success(result.message ?? "Saved.");
                setOpen(false);
              })
            }
          >
            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save pack
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeletePack({ slug, name }: { slug: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost" size="sm" disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await deletePrepPack(slug);
          if (!result.ok) { toast.error(result.error); return; }
          toast.success(`"${name}" deleted.`);
        })
      }
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : "Delete"}
    </Button>
  );
}

/**
 * Bulk import from pasted CSV.
 *
 * A paste rather than a file upload: a spreadsheet parser was the one
 * dependency in the original module with a live security advisory, and an
 * admin can see exactly what they are about to import this way.
 */
export function BulkUpload({ categories }: { categories: { slug: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState(categories[0]?.slug ?? "aptitude");
  const [csv, setCsv] = useState("");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ created: number; skipped: number; problems: string[] } | null>(null);

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setResult(null); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><Upload className="mr-1.5 size-4" />Bulk import</Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import questions from CSV</DialogTitle>
          <DialogDescription>
            Paste rows with a header. Required columns: question, optionA, optionB, optionC, optionD, answer.
            Optional: section, topic, explanation, difficulty, minutes.
          </DialogDescription>
        </DialogHeader>

        <div>
          <Label htmlFor="bulk-cat">Category</Label>
          <select id="bulk-cat" value={slug} onChange={(e) => setSlug(e.target.value)}
            className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm">
            {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </div>

        <div>
          <Label htmlFor="bulk-csv">CSV</Label>
          <Textarea id="bulk-csv" rows={10} value={csv} onChange={(e) => setCsv(e.target.value)}
            className="mt-1.5 font-mono text-xs"
            placeholder={'question,optionA,optionB,optionC,optionD,answer,section,topic,difficulty\n"What is 15% of 200?",20,25,30,35,C,QUANTITATIVE,Percentages,EASY'} />
        </div>

        {result ? (
          <div className="rounded-xl border bg-muted/40 p-3 text-sm">
            <p className="font-medium">{result.created} question{result.created === 1 ? "" : "s"} imported.</p>
            {result.skipped > 0 ? (
              <>
                <p className="mt-1 text-muted-foreground">{result.skipped} row{result.skipped === 1 ? "" : "s"} skipped:</p>
                <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">
                  {result.problems.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Close</Button>
          <Button
            disabled={pending || !csv.trim()}
            onClick={() =>
              start(async () => {
                const res = await bulkUploadQuestions(slug, csv);
                if (!res.ok) { toast.error(res.error); return; }
                setResult({ created: res.created, skipped: res.skipped, problems: res.problems });
                setCsv("");
                toast.success(`${res.created} imported.`);
              })
            }
          >
            {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PackBadges({ pack }: { pack: PackRow }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {!pack.isActive ? <Badge variant="outline">hidden</Badge> : null}
      {pack.company ? <Badge variant="secondary">{pack.company.name}</Badge> : null}
      <Badge variant="outline">{pack.questionCount}q · {pack.durationMinutes}m</Badge>
    </div>
  );
}
