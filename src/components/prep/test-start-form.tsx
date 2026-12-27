"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { beginTest } from "@/server/actions/prep";

type Section = { value: string; label: string; available: number };
type Preset = { questions: number; minutes: number; label: string };

const PRESETS: Preset[] = [
  { questions: 10, minutes: 10, label: "Quick 10" },
  { questions: 20, minutes: 20, label: "Standard 20" },
  { questions: 30, minutes: 35, label: "Full 30" },
  { questions: 50, minutes: 60, label: "Marathon 50" },
];

export function TestStartForm({
  categorySlug,
  sections,
  companies,
  roles,
}: {
  categorySlug: string;
  sections: Section[];
  companies: { id: string; name: string }[];
  roles: { id: string; title: string }[];
}) {
  const available = sections.filter((s) => s.available > 0);
  const [picked, setPicked] = useState<string[]>(available.slice(0, 1).map((s) => s.value));
  const [levels, setLevels] = useState<string[]>([]);
  const [preset, setPreset] = useState("20");
  const [negative, setNegative] = useState(true);
  const [companyId, setCompanyId] = useState<string>("");
  const [roleId, setRoleId] = useState<string>("");
  const [pending, start] = useTransition();

  const chosen = PRESETS.find((p) => String(p.questions) === preset) ?? PRESETS[1];
  const pool = available.filter((s) => picked.includes(s.value)).reduce((n, s) => n + s.available, 0);
  const tooFew = pool > 0 && pool < chosen.questions;

  function submit() {
    if (picked.length === 0) return toast.error("Pick at least one section.");
    start(async () => {
      const result = await beginTest({
        categorySlug,
        sections: picked as never,
        difficulties: levels as never,
        questionCount: chosen.questions,
        durationMinutes: chosen.minutes,
        negativeMarking: negative,
        companyId: companyId || null,
        roleId: roleId || null,
      });
      // A successful start redirects, so anything that comes back is a problem.
      if (result && !result.ok) toast.error(result.error);
    });
  }

  return (
    <div className="space-y-6 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
      <div>
        <Label className="mb-2 block">Sections</Label>
        <ToggleGroup type="multiple" variant="outline" value={picked} onValueChange={(v) => v.length && setPicked(v)} className="flex-wrap justify-start">
          {available.map((s) => (
            <ToggleGroupItem key={s.value} value={s.value} className="rounded-full px-4">
              {s.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{s.available}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="mt-2 text-xs text-muted-foreground">Pick more than one for a mixed paper.</p>
      </div>

      <div>
        <Label className="mb-2 block">Difficulty</Label>
        <ToggleGroup type="multiple" variant="outline" value={levels} onValueChange={setLevels} className="flex-wrap justify-start">
          <ToggleGroupItem value="EASY" className="rounded-full px-4">Easy</ToggleGroupItem>
          <ToggleGroupItem value="MEDIUM" className="rounded-full px-4">Medium</ToggleGroupItem>
          <ToggleGroupItem value="HARD" className="rounded-full px-4">Hard</ToggleGroupItem>
        </ToggleGroup>
        <p className="mt-2 text-xs text-muted-foreground">Leave all three off for a paper that mixes every level, which is what a real test does.</p>
      </div>

      <div>
        <Label className="mb-2 block">Length</Label>
        <ToggleGroup type="single" variant="outline" value={preset} onValueChange={(v) => v && setPreset(v)} className="flex-wrap justify-start">
          {PRESETS.map((p) => (
            <ToggleGroupItem key={p.questions} value={String(p.questions)} className="rounded-full px-4">
              {p.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{p.minutes}m</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {tooFew && (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
            Only {pool} questions match those filters, so your paper will be shorter than {chosen.questions}.
          </p>
        )}
      </div>

      {(companies.length > 0 || roles.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {companies.length > 0 && (
            <div>
              <Label htmlFor="company" className="mb-2 block">Target company <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <select
                id="company"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Any company</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}
          {roles.length > 0 && (
            <div>
              <Label htmlFor="role" className="mb-2 block">Target role <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <select
                id="role"
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Any role</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </select>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between rounded-xl border bg-muted/20 p-3">
        <div>
          <Label htmlFor="negative" className="cursor-pointer">Negative marking</Label>
          <p className="text-xs text-muted-foreground">A quarter mark off for a wrong answer, as most placement tests do. Blanks are never penalised.</p>
        </div>
        <Switch id="negative" checked={negative} onCheckedChange={setNegative} />
      </div>

      <Button onClick={submit} disabled={pending} size="lg" className="w-full rounded-full">
        {pending ? <><Loader2 className="animate-spin" /> Building your paper…</> : `Start ${chosen.questions}-question test`}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        The timer runs on our server, so closing the tab does not stop it. You can pause by leaving — your answers are saved as you go.
      </p>
    </div>
  );
}
