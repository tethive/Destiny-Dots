"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { beginInterview } from "@/server/actions/prep";

type Option = { id: string; label: string };

export type InterviewDefaults = {
  type: string;
  companyId: string | null;
  customCompany: string | null;
  roleId: string | null;
  customRole: string | null;
  experience: string;
  difficulty: string;
  questionCount: number;
  durationMinutes: number;
};

const TYPES: Option[] = [
  { id: "TECHNICAL", label: "Technical" },
  { id: "HR", label: "HR" },
  { id: "MANAGERIAL", label: "Managerial" },
  { id: "MIXED", label: "Mixed" },
];

const EXPERIENCE: Option[] = [
  { id: "FRESHER", label: "Fresher" },
  { id: "JUNIOR", label: "1–3 years" },
  { id: "MID", label: "3–5 years" },
  { id: "SENIOR", label: "5+ years" },
];

const LENGTHS = [
  { questions: 5, minutes: 15, label: "Short" },
  { questions: 8, minutes: 25, label: "Standard" },
  { questions: 12, minutes: 40, label: "Full" },
];

export function InterviewStartForm({
  companies,
  roles,
  resumes,
  defaults,
  aiAvailable,
}: {
  companies: Option[];
  roles: Option[];
  resumes: { id: string; label: string; consented: boolean }[];
  defaults: InterviewDefaults | null;
  aiAvailable: boolean;
}) {
  const [type, setType] = useState(defaults?.type ?? "TECHNICAL");
  const [companyId, setCompanyId] = useState(defaults?.companyId ?? "");
  const [customCompany, setCustomCompany] = useState(defaults?.customCompany ?? "");
  const [roleId, setRoleId] = useState(defaults?.roleId ?? "");
  const [customRole, setCustomRole] = useState(defaults?.customRole ?? "");
  const [resumeId, setResumeId] = useState("");
  const [experience, setExperience] = useState(defaults?.experience ?? "FRESHER");
  const [difficulty, setDifficulty] = useState(defaults?.difficulty ?? "MEDIUM");
  const [length, setLength] = useState(String(defaults?.questionCount ?? 8));
  const [pending, start] = useTransition();

  const chosen = LENGTHS.find((l) => String(l.questions) === length) ?? LENGTHS[1];
  const usable = resumes.filter((r) => r.consented);

  function submit() {
    start(async () => {
      const result = await beginInterview({
        type: type as never,
        companyId: companyId || null,
        customCompany: companyId ? null : customCompany.trim() || null,
        roleId: roleId || null,
        customRole: roleId ? null : customRole.trim() || null,
        resumeId: resumeId || null,
        experience: experience as never,
        difficulty: difficulty as never,
        questionCount: chosen.questions,
        durationMinutes: chosen.minutes,
      });
      if (result && !result.ok) toast.error(result.error);
    });
  }

  return (
    <div className="space-y-6 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
      {!aiAvailable && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3 text-sm text-amber-800 dark:text-amber-300">
          The AI interviewer is offline right now. You can still sit a round — questions come from our curated bank — but the
          round will not be marked until it is back. Your answers are kept either way.
        </p>
      )}

      <div>
        <Label className="mb-2 block">Round type</Label>
        <ToggleGroup type="single" variant="outline" value={type} onValueChange={(v) => v && setType(v)} className="flex-wrap justify-start">
          {TYPES.map((t) => (
            <ToggleGroupItem key={t.id} value={t.id} className="rounded-full px-4">{t.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="company" className="mb-2 block">Company</Label>
          <select
            id="company"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="">Not specific / type my own</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          {!companyId && (
            <Input
              value={customCompany}
              onChange={(e) => setCustomCompany(e.target.value)}
              placeholder="e.g. Freshworks"
              maxLength={80}
              className="mt-2"
            />
          )}
        </div>

        <div>
          <Label htmlFor="role" className="mb-2 block">Role</Label>
          <select
            id="role"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="">Not specific / type my own</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          {!roleId && (
            <Input
              value={customRole}
              onChange={(e) => setCustomRole(e.target.value)}
              placeholder="e.g. Backend Engineer"
              maxLength={80}
              className="mt-2"
            />
          )}
        </div>
      </div>

      <div>
        <Label className="mb-2 block">Your experience</Label>
        <ToggleGroup type="single" variant="outline" value={experience} onValueChange={(v) => v && setExperience(v)} className="flex-wrap justify-start">
          {EXPERIENCE.map((e) => (
            <ToggleGroupItem key={e.id} value={e.id} className="rounded-full px-4">{e.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label className="mb-2 block">Difficulty</Label>
          <ToggleGroup type="single" variant="outline" value={difficulty} onValueChange={(v) => v && setDifficulty(v)} className="flex-wrap justify-start">
            <ToggleGroupItem value="EASY" className="rounded-full px-4">Easy</ToggleGroupItem>
            <ToggleGroupItem value="MEDIUM" className="rounded-full px-4">Medium</ToggleGroupItem>
            <ToggleGroupItem value="HARD" className="rounded-full px-4">Hard</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div>
          <Label className="mb-2 block">Length</Label>
          <ToggleGroup type="single" variant="outline" value={length} onValueChange={(v) => v && setLength(v)} className="flex-wrap justify-start">
            {LENGTHS.map((l) => (
              <ToggleGroupItem key={l.questions} value={String(l.questions)} className="rounded-full px-4">
                {l.label}
                <span className="ml-1.5 text-xs text-muted-foreground">{l.questions}Q</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>

      {usable.length > 0 && (
        <div>
          <Label htmlFor="resume" className="mb-2 block">
            Use my CV <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <select
            id="resume"
            value={resumeId}
            onChange={(e) => setResumeId(e.target.value)}
            className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <option value="">Don&apos;t use my CV</option>
            {usable.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          <p className="mt-2 text-xs text-muted-foreground">
            The interviewer will ask about your real projects instead of generic ones. Only CVs you have allowed the AI to read
            appear here.
          </p>
        </div>
      )}

      <Button onClick={submit} disabled={pending} size="lg" className="w-full rounded-full">
        {pending ? <><Loader2 className="animate-spin" /> Setting up your interviewer…</> : `Start ${chosen.questions}-question round`}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        You have {chosen.minutes} minutes. Answer in your own words, as you would out loud — the interviewer follows up on what you say.
      </p>
    </div>
  );
}
