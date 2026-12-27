"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EnumSelect, Field } from "@/components/admin/form-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  deleteCompany,
  deleteInterviewQuestion,
  deleteKnowledge,
  deleteRole,
  deleteTestQuestion,
  saveAiConfig,
  saveCompany,
  saveInterviewQuestion,
  saveKnowledge,
  saveRole,
  saveTestQuestion,
  type AdminResult,
} from "@/server/actions/prep-admin";

const SECTION_OPTIONS = {
  QUANTITATIVE: "Quantitative",
  LOGICAL: "Logical reasoning",
  VERBAL: "Verbal ability",
  DATA_INTERPRETATION: "Data interpretation",
  TECHNICAL: "Technical",
  HR: "HR",
  GENERAL: "General",
};
const LEVEL_OPTIONS = { EASY: "Easy", MEDIUM: "Medium", HARD: "Hard" };
const TYPE_OPTIONS = { TECHNICAL: "Technical", HR: "HR", MANAGERIAL: "Managerial", MIXED: "Mixed" };
const EXPERIENCE_OPTIONS = { FRESHER: "Fresher", JUNIOR: "1–3 years", MID: "3–5 years", SENIOR: "5+ years" };

/** Shared sheet shell: opens, submits, reports, closes, refreshes. */
function EditorSheet({
  title,
  description,
  isNew,
  label,
  wide,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  isNew: boolean;
  label?: string;
  wide?: boolean;
  onSubmit: () => Promise<AdminResult>;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {isNew ? (
          <Button size="lg" className="rounded-full"><Plus /> {label ?? "New"}</Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label="Edit"><Pencil /></Button>
        )}
      </SheetTrigger>
      <SheetContent className={wide ? "w-full overflow-y-auto sm:max-w-3xl" : "w-full overflow-y-auto sm:max-w-xl"}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <form
          className="space-y-4 px-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await onSubmit();
              if (!res.ok) return void toast.error(res.error);
              toast.success(res.message);
              setOpen(false);
              router.refresh();
            });
          }}
        >
          {children}
          <SheetFooter className="px-0">
            <Button type="submit" size="lg" className="rounded-full" disabled={pending}>
              {pending && <LoaderCircle className="animate-spin" />} Save
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** Delete button with a confirm step, shared by every list here. */
export function DeletePrepRow({
  id,
  kind,
  name,
}: {
  id: string;
  kind: "test-question" | "interview-question" | "company" | "role" | "knowledge";
  name: string;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();

  const remove = {
    "test-question": deleteTestQuestion,
    "interview-question": deleteInterviewQuestion,
    company: deleteCompany,
    role: deleteRole,
    knowledge: deleteKnowledge,
  }[kind];

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Delete ${name}`}
      disabled={pending}
      onClick={() => {
        if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
        start(async () => {
          const res = await remove(id);
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.message);
          router.refresh();
        });
      }}
    >
      {pending ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
    </Button>
  );
}

/* -------------------------------------------------------------------------- */
/* Written-test question                                                        */
/* -------------------------------------------------------------------------- */

export type TestQuestionRow = {
  id: string;
  categoryId: string;
  section: string;
  topic: string | null;
  text: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: string;
  explanation: string | null;
  difficulty: string;
  minutes: number;
  isActive: boolean;
};

export function TestQuestionEditor({
  question,
  categories,
}: {
  question?: TestQuestionRow;
  categories: { id: string; name: string }[];
}) {
  const [form, setForm] = useState({
    categoryId: question?.categoryId ?? categories[0]?.id ?? "",
    section: question?.section ?? "QUANTITATIVE",
    topic: question?.topic ?? "",
    text: question?.text ?? "",
    optionA: question?.optionA ?? "",
    optionB: question?.optionB ?? "",
    optionC: question?.optionC ?? "",
    optionD: question?.optionD ?? "",
    correctOption: question?.correctOption ?? "A",
    explanation: question?.explanation ?? "",
    difficulty: question?.difficulty ?? "MEDIUM",
    minutes: question?.minutes ?? 1,
    isActive: question?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <EditorSheet
      isNew={!question}
      label="New question"
      wide
      title={question ? "Edit question" : "New question"}
      description="Four options, one correct. The explanation is shown to students after they submit, so write it as a worked solution."
      onSubmit={() => saveTestQuestion({ id: question?.id ?? null, ...form } as never)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <EnumSelect value={form.categoryId} onChange={(v) => set("categoryId", v)} options={Object.fromEntries(categories.map((c) => [c.id, c.name]))} />
        </Field>
        <Field label="Section">
          <EnumSelect value={form.section} onChange={(v) => set("section", v)} options={SECTION_OPTIONS} />
        </Field>
      </div>

      <Field label="Topic" hint="Used to tell a student which topics to revise, so keep it consistent (e.g. Percentages, Arrays).">
        <Input value={form.topic} onChange={(e) => set("topic", e.target.value)} maxLength={80} placeholder="Percentages" />
      </Field>

      <Field label="Question">
        <Textarea value={form.text} onChange={(e) => set("text", e.target.value)} rows={4} maxLength={4000} required />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["A", "B", "C", "D"] as const).map((letter) => (
          <Field key={letter} label={`Option ${letter}`}>
            <Input
              value={form[`option${letter}` as "optionA"]}
              onChange={(e) => set(`option${letter}` as "optionA", e.target.value)}
              maxLength={500}
              required
            />
          </Field>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Correct answer">
          <ToggleGroup type="single" variant="outline" value={form.correctOption} onValueChange={(v) => v && set("correctOption", v)}>
            {(["A", "B", "C", "D"] as const).map((l) => (
              <ToggleGroupItem key={l} value={l} className="px-4">{l}</ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <Field label="Difficulty">
          <EnumSelect value={form.difficulty} onChange={(v) => set("difficulty", v)} options={LEVEL_OPTIONS} />
        </Field>
        <Field label="Minutes" hint="Used to size a paper.">
          <Input type="number" min={1} max={30} value={form.minutes} onChange={(e) => set("minutes", Number(e.target.value))} />
        </Field>
      </div>

      <Field label="Explanation" hint="Shown after submission. Explain the method, not just the answer.">
        <Textarea value={form.explanation} onChange={(e) => set("explanation", e.target.value)} rows={4} maxLength={4000} />
      </Field>

      <div className="flex items-center justify-between rounded-xl border p-3">
        <div>
          <p className="text-sm font-medium">Live</p>
          <p className="text-xs text-muted-foreground">Off means it stays in the bank but is never drawn into a new paper.</p>
        </div>
        <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </div>
    </EditorSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* Interview question                                                           */
/* -------------------------------------------------------------------------- */

export type InterviewQuestionRow = {
  id: string;
  type: string;
  text: string;
  topic: string | null;
  domainTags: string[];
  difficulty: string;
  isActive: boolean;
};

export function InterviewQuestionEditor({ question }: { question?: InterviewQuestionRow }) {
  const [form, setForm] = useState({
    type: question?.type ?? "TECHNICAL",
    text: question?.text ?? "",
    topic: question?.topic ?? "",
    domainTags: (question?.domainTags ?? []).join(", "),
    difficulty: question?.difficulty ?? "MEDIUM",
    isActive: question?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <EditorSheet
      isNew={!question}
      label="New question"
      title={question ? "Edit question" : "New interview question"}
      description="These are the fallback when the AI interviewer is unavailable, so write questions that stand on their own."
      onSubmit={() =>
        saveInterviewQuestion({
          id: question?.id ?? null,
          ...form,
          domainTags: form.domainTags.split(",").map((t) => t.trim()).filter(Boolean),
        } as never)
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Round type">
          <EnumSelect value={form.type} onChange={(v) => set("type", v)} options={TYPE_OPTIONS} />
        </Field>
        <Field label="Difficulty">
          <EnumSelect value={form.difficulty} onChange={(v) => set("difficulty", v)} options={LEVEL_OPTIONS} />
        </Field>
      </div>

      <Field label="Question">
        <Textarea value={form.text} onChange={(e) => set("text", e.target.value)} rows={3} maxLength={1000} required />
      </Field>

      <Field label="Topic">
        <Input value={form.topic} onChange={(e) => set("topic", e.target.value)} maxLength={80} placeholder="System design" />
      </Field>

      <Field label="Domain tags" hint="Comma separated, matching our domain tags (e.g. ai-ml, cloud, cybersecurity).">
        <Input value={form.domainTags} onChange={(e) => set("domainTags", e.target.value)} placeholder="full-stack, cloud" />
      </Field>

      <div className="flex items-center justify-between rounded-xl border p-3">
        <p className="text-sm font-medium">Live</p>
        <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </div>
    </EditorSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* Company and role                                                             */
/* -------------------------------------------------------------------------- */

export type CompanyRow = {
  id: string;
  name: string;
  industry: string | null;
  description: string | null;
  interviewStyle: string | null;
  isActive: boolean;
};

export function CompanyEditor({ company }: { company?: CompanyRow }) {
  const [form, setForm] = useState({
    name: company?.name ?? "",
    industry: company?.industry ?? "",
    description: company?.description ?? "",
    interviewStyle: company?.interviewStyle ?? "",
    isActive: company?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <EditorSheet
      isNew={!company}
      label="New company"
      title={company ? `Edit ${company.name}` : "New company"}
      description="What you write under interview style is given to the AI interviewer, so describe how this company really interviews."
      onSubmit={() => saveCompany({ id: company?.id ?? null, ...form })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required />
        </Field>
        <Field label="Industry">
          <Input value={form.industry} onChange={(e) => set("industry", e.target.value)} maxLength={80} placeholder="IT services" />
        </Field>
      </div>

      <Field label="Description">
        <Textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={2} maxLength={1000} />
      </Field>

      <Field
        label="Interview style"
        hint="Given to the AI interviewer verbatim. e.g. 'Two technical rounds, heavy on DSA and SQL, then a managerial round focused on ownership.'"
      >
        <Textarea value={form.interviewStyle} onChange={(e) => set("interviewStyle", e.target.value)} rows={5} maxLength={2000} />
      </Field>

      <div className="flex items-center justify-between rounded-xl border p-3">
        <p className="text-sm font-medium">Offer to students</p>
        <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </div>
    </EditorSheet>
  );
}

export type RoleRow = {
  id: string;
  title: string;
  description: string | null;
  keySkills: string[];
  levels: string[];
  isActive: boolean;
};

export function RoleEditor({ role }: { role?: RoleRow }) {
  const [form, setForm] = useState({
    title: role?.title ?? "",
    description: role?.description ?? "",
    keySkills: (role?.keySkills ?? []).join(", "),
    levels: role?.levels ?? ["FRESHER"],
    isActive: role?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <EditorSheet
      isNew={!role}
      label="New role"
      title={role ? `Edit ${role.title}` : "New role"}
      description="Roles students can target. Key skills steer which questions the AI reaches for."
      onSubmit={() =>
        saveRole({
          id: role?.id ?? null,
          ...form,
          keySkills: form.keySkills.split(",").map((s) => s.trim()).filter(Boolean),
        } as never)
      }
    >
      <Field label="Title">
        <Input value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={80} required />
      </Field>

      <Field label="Description">
        <Textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={2} maxLength={1000} />
      </Field>

      <Field label="Key skills" hint="Comma separated.">
        <Input value={form.keySkills} onChange={(e) => set("keySkills", e.target.value)} placeholder="Python, SQL, system design" />
      </Field>

      <Field label="Suits which experience levels">
        <ToggleGroup type="multiple" variant="outline" value={form.levels} onValueChange={(v) => set("levels", v)} className="flex-wrap justify-start">
          {Object.entries(EXPERIENCE_OPTIONS).map(([v, l]) => (
            <ToggleGroupItem key={v} value={v} className="rounded-full px-3">{l}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>

      <div className="flex items-center justify-between rounded-xl border p-3">
        <p className="text-sm font-medium">Offer to students</p>
        <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </div>
    </EditorSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* Knowledge document                                                           */
/* -------------------------------------------------------------------------- */

export type KnowledgeRow = {
  id: string;
  title: string;
  topic: string | null;
  type: string | null;
  company: string | null;
  role: string | null;
  sourceUrl: string | null;
  content: string;
  isActive: boolean;
};

export function KnowledgeEditor({ document }: { document?: KnowledgeRow }) {
  const [form, setForm] = useState({
    title: document?.title ?? "",
    topic: document?.topic ?? "",
    type: document?.type ?? "",
    company: document?.company ?? "",
    role: document?.role ?? "",
    sourceUrl: document?.sourceUrl ?? "",
    content: document?.content ?? "",
    isActive: document?.isActive ?? true,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <EditorSheet
      isNew={!document}
      label="New document"
      wide
      title={document ? "Edit document" : "New knowledge document"}
      description="Material the AI interviewer may draw on. It is embedded for search on save, which takes a moment."
      onSubmit={() => saveKnowledge({ id: document?.id ?? null, ...form, type: (form.type || null) as never })}
    >
      <Field label="Title">
        <Input value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={200} required />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Topic">
          <Input value={form.topic} onChange={(e) => set("topic", e.target.value)} maxLength={80} placeholder="Behavioural questions" />
        </Field>
        <Field label="Round type" hint="Leave blank to use it in any round.">
          <EnumSelect value={form.type} onChange={(v) => set("type", v)} options={TYPE_OPTIONS} placeholder="Any round" />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company" hint="Leave blank if it applies everywhere.">
          <Input value={form.company} onChange={(e) => set("company", e.target.value)} maxLength={80} />
        </Field>
        <Field label="Role">
          <Input value={form.role} onChange={(e) => set("role", e.target.value)} maxLength={80} />
        </Field>
      </div>

      <Field label="Source URL" hint="Where this came from. Store a link, never a copy of someone else's page.">
        <Input type="url" value={form.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} maxLength={500} placeholder="https://" />
      </Field>

      <Field label="Content" hint="Plain text. It is split into chunks of about 900 characters and embedded for retrieval.">
        <Textarea value={form.content} onChange={(e) => set("content", e.target.value)} rows={14} maxLength={100_000} required />
      </Field>

      <div className="flex items-center justify-between rounded-xl border p-3">
        <div>
          <p className="text-sm font-medium">Searchable</p>
          <p className="text-xs text-muted-foreground">Turning this off deletes its index until you turn it back on.</p>
        </div>
        <Switch checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </div>
    </EditorSheet>
  );
}

/* -------------------------------------------------------------------------- */
/* AI configuration                                                             */
/* -------------------------------------------------------------------------- */

export function AiConfigForm({
  config,
}: {
  config: {
    maxQuestions: number;
    sessionDurationMinutes: number;
    maxTokensPerCall: number;
    sessionRecoveryHours: number;
    rubricVersion: string;
    technicalRubricWeights: Record<string, number>;
    hrRubricWeights: Record<string, number>;
  };
}) {
  const [form, setForm] = useState({
    maxQuestions: config.maxQuestions,
    sessionDurationMinutes: config.sessionDurationMinutes,
    maxTokensPerCall: config.maxTokensPerCall,
    sessionRecoveryHours: config.sessionRecoveryHours,
    rubricVersion: config.rubricVersion,
    technical: JSON.stringify(config.technicalRubricWeights, null, 2),
    hr: JSON.stringify(config.hrRubricWeights, null, 2),
  });
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        let technicalRubricWeights: Record<string, number>;
        let hrRubricWeights: Record<string, number>;
        try {
          technicalRubricWeights = JSON.parse(form.technical);
          hrRubricWeights = JSON.parse(form.hr);
        } catch {
          return void toast.error("The rubric weights must be valid JSON.");
        }
        start(async () => {
          const res = await saveAiConfig({
            maxQuestions: form.maxQuestions,
            sessionDurationMinutes: form.sessionDurationMinutes,
            maxTokensPerCall: form.maxTokensPerCall,
            sessionRecoveryHours: form.sessionRecoveryHours,
            rubricVersion: form.rubricVersion,
            technicalRubricWeights,
            hrRubricWeights,
          });
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.message);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Default questions per round" hint="A student can still pick a shorter or longer round, up to 12.">
          <Input type="number" min={3} max={12} value={form.maxQuestions} onChange={(e) => set("maxQuestions", Number(e.target.value))} />
        </Field>
        <Field label="Default minutes per round">
          <Input type="number" min={5} max={90} value={form.sessionDurationMinutes} onChange={(e) => set("sessionDurationMinutes", Number(e.target.value))} />
        </Field>
        <Field label="Max tokens per AI call" hint="Caps what one question or report can cost.">
          <Input type="number" min={256} max={8192} step={128} value={form.maxTokensPerCall} onChange={(e) => set("maxTokensPerCall", Number(e.target.value))} />
        </Field>
        <Field label="Recovery window (hours)" hint="How long a student has to resume a round they walked away from.">
          <Input type="number" min={1} max={168} value={form.sessionRecoveryHours} onChange={(e) => set("sessionRecoveryHours", Number(e.target.value))} />
        </Field>
      </div>

      <Field label="Rubric version" hint="Stamped on every report, so you can tell which rubric scored it.">
        <Input value={form.rubricVersion} onChange={(e) => set("rubricVersion", e.target.value)} maxLength={20} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Technical rubric weights" hint="Dimension name to weight. The overall score is their weighted mean.">
          <Textarea value={form.technical} onChange={(e) => set("technical", e.target.value)} rows={8} className="font-mono text-xs" />
        </Field>
        <Field label="HR and managerial rubric weights">
          <Textarea value={form.hr} onChange={(e) => set("hr", e.target.value)} rows={8} className="font-mono text-xs" />
        </Field>
      </div>

      <Button type="submit" size="lg" className="rounded-full" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" />} Save configuration
      </Button>
    </form>
  );
}
