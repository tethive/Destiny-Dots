import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Database, FileQuestion, MessagesSquare } from "lucide-react";
import {
  AiConfigForm,
  CompanyEditor,
  DeletePrepRow,
  InterviewQuestionEditor,
  KnowledgeEditor,
  RoleEditor,
} from "@/components/admin/prep-editors";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { aiEnabled } from "@/lib/ai";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { getAiConfig } from "@/server/prep/ai";
import { countOpenReports } from "@/server/prep/practice";

export const metadata: Metadata = { title: "Interview bank" };

export default async function AdminInterviewPage() {
  await requireAdmin();

  const [config, companies, roles, knowledge, interviewQuestions, counts, index, openReports] = await Promise.all([
    getAiConfig(),
    db.interviewCompany.findMany({ orderBy: { name: "asc" } }),
    db.interviewRole.findMany({ orderBy: { title: "asc" } }),
    db.interviewKnowledge.findMany({ orderBy: { updatedAt: "desc" } }),
    db.interviewQuestion.findMany({ orderBy: [{ type: "asc" }, { createdAt: "asc" }] }),
    Promise.all([
      db.testQuestion.count({ where: { isActive: true } }),
      db.testAttempt.count({ where: { status: "SUBMITTED" } }),
      db.interviewSession.count({ where: { status: "COMPLETED" } }),
      db.resumeUpload.count(),
    ]),
    db.ragDocument.groupBy({ by: ["status"], _count: { _all: true }, _sum: { chunkCount: true } }),
    countOpenReports(),
  ]);

  const [bankSize, papersSat, roundsDone, cvsUploaded] = counts;
  const chunks = index.reduce((n, row) => n + (row._sum.chunkCount ?? 0), 0);
  const failed = index.find((row) => row.status === "FAILED")?._count._all ?? 0;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Interview bank"
        description="The question banks, company profiles and reference material behind interview prep."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/admin/interview/questions">Written-test bank <ArrowRight data-icon="inline-end" /></Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/admin/interview/quality">
                Question quality
                {openReports > 0 ? <Badge variant="destructive" className="ml-2">{openReports}</Badge> : null}
              </Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/admin/interview/packs">Prep packs <ArrowRight data-icon="inline-end" /></Link>
            </Button>
          </div>
        }
      />

      {!aiEnabled && (
        <p className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3 text-sm text-amber-800 dark:text-amber-300">
          No Gemini API key is configured, so mock interviews fall back to the curated bank below and rounds are not marked.
          Written tests and ATS scoring are unaffected — both run without AI.
        </p>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Test questions" value={bankSize} hint="Live in the bank" icon={FileQuestion} />
        <StatCard label="Papers sat" value={papersSat} hint="Submitted by students" />
        <StatCard label="Rounds marked" value={roundsDone} hint="Completed mock interviews" icon={MessagesSquare} />
        <StatCard
          label="Searchable chunks"
          value={chunks}
          hint={failed > 0 ? `${failed} document${failed === 1 ? "" : "s"} failed to index` : "All documents indexed"}
          icon={Database}
        />
      </div>

      <Tabs defaultValue="knowledge">
        <TabsList className="mb-6">
          <TabsTrigger value="knowledge">Knowledge base</TabsTrigger>
          <TabsTrigger value="questions">Interview questions</TabsTrigger>
          <TabsTrigger value="companies">Companies</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
          <TabsTrigger value="ai">AI settings</TabsTrigger>
        </TabsList>

        <TabsContent value="knowledge">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <p className="max-w-2xl text-sm text-muted-foreground">
              Material the AI interviewer may draw on when writing a question. Keep it original or licensed — store a link to
              someone else&apos;s page, never a copy of it.
            </p>
            <KnowledgeEditor />
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Title</TableHead>
                    <TableHead>Topic</TableHead>
                    <TableHead>Applies to</TableHead>
                    <TableHead className="text-right">Words</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {knowledge.length === 0 && (
                    <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">No documents yet.</TableCell></TableRow>
                  )}
                  {knowledge.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="pl-5 font-medium">
                        {d.sourceUrl ? (
                          <a href={d.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">{d.title}</a>
                        ) : (
                          d.title
                        )}
                        {d.isSample && <Badge variant="outline" className="ml-2">Sample</Badge>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{d.topic ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {[d.type?.toLowerCase(), d.company, d.role].filter(Boolean).join(" · ") || "Any round"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {d.content.trim().split(/\s+/).length}
                      </TableCell>
                      <TableCell>
                        <Badge variant={d.isActive ? "secondary" : "outline"}>{d.isActive ? "Searchable" : "Hidden"}</Badge>
                      </TableCell>
                      <TableCell className="pr-5">
                        <div className="flex justify-end">
                          <KnowledgeEditor document={{ ...d, type: d.type ?? null }} />
                          <DeletePrepRow id={d.id} kind="knowledge" name={d.title} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="questions">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <p className="max-w-2xl text-sm text-muted-foreground">
              The fallback bank for mock interviews. When the AI is unavailable, or when it returns nothing usable, questions come
              from here in order — so put your strongest openers first.
            </p>
            <InterviewQuestionEditor />
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Question</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Topic</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {interviewQuestions.length === 0 && (
                    <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">No questions yet.</TableCell></TableRow>
                  )}
                  {interviewQuestions.map((q) => (
                    <TableRow key={q.id}>
                      <TableCell className="max-w-md pl-5"><p className="truncate font-medium">{q.text}</p></TableCell>
                      <TableCell><Badge variant="outline">{q.type.toLowerCase()}</Badge></TableCell>
                      <TableCell className="text-muted-foreground">{q.topic ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{q.difficulty.toLowerCase()}</TableCell>
                      <TableCell><Badge variant={q.isActive ? "secondary" : "outline"}>{q.isActive ? "Live" : "Hidden"}</Badge></TableCell>
                      <TableCell className="pr-5">
                        <div className="flex justify-end">
                          <InterviewQuestionEditor question={q} />
                          <DeletePrepRow id={q.id} kind="interview-question" name={q.text.slice(0, 40)} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="companies">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <p className="max-w-2xl text-sm text-muted-foreground">
              Companies students can target. The interview style you write here is handed to the AI interviewer, so it is the main
              lever on how a round feels.
            </p>
            <CompanyEditor />
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Company</TableHead>
                    <TableHead>Industry</TableHead>
                    <TableHead>Style noted</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companies.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="pl-5 font-medium">
                        {c.name}
                        {c.isCustom && <Badge variant="outline" className="ml-2">Student added</Badge>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{c.industry ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{c.interviewStyle ? "Yes" : "Not yet"}</TableCell>
                      <TableCell><Badge variant={c.isActive ? "secondary" : "outline"}>{c.isActive ? "Offered" : "Hidden"}</Badge></TableCell>
                      <TableCell className="pr-5">
                        <div className="flex justify-end">
                          <CompanyEditor company={c} />
                          <DeletePrepRow id={c.id} kind="company" name={c.name} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="roles">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <p className="max-w-2xl text-sm text-muted-foreground">Roles students can interview for, and the skills each one implies.</p>
            <RoleEditor />
          </div>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Role</TableHead>
                    <TableHead>Key skills</TableHead>
                    <TableHead>Levels</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-5" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roles.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="pl-5 font-medium">{r.title}</TableCell>
                      <TableCell className="max-w-xs text-muted-foreground"><p className="truncate">{r.keySkills.join(", ") || "—"}</p></TableCell>
                      <TableCell className="text-muted-foreground">{r.levels.map((l) => l.toLowerCase()).join(", ") || "any"}</TableCell>
                      <TableCell><Badge variant={r.isActive ? "secondary" : "outline"}>{r.isActive ? "Offered" : "Hidden"}</Badge></TableCell>
                      <TableCell className="pr-5">
                        <div className="flex justify-end">
                          <RoleEditor role={r} />
                          <DeletePrepRow id={r.id} kind="role" name={r.title} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="ai">
          <div className="max-w-3xl rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
            <p className="mb-1 font-semibold">AI interviewer</p>
            <p className="mb-5 text-sm text-muted-foreground">
              Defaults for new rounds and the rubric reports are scored against. {cvsUploaded} CV{cvsUploaded === 1 ? " has" : "s have"} been
              uploaded so far; only those whose owner consented are ever sent to Gemini.
            </p>
            <AiConfigForm
              config={{
                maxQuestions: config.maxQuestions,
                sessionDurationMinutes: config.sessionDurationMinutes,
                maxTokensPerCall: config.maxTokensPerCall,
                sessionRecoveryHours: config.sessionRecoveryHours,
                rubricVersion: config.rubricVersion,
                technicalRubricWeights: (config.technicalRubricWeights ?? {}) as Record<string, number>,
                hrRubricWeights: (config.hrRubricWeights ?? {}) as Record<string, number>,
              }}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
