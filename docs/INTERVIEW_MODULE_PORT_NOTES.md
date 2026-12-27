# Interview prep module — porting record

What was taken from Sanjay's module, what changed on the way in, and what was
left out. Written so the decisions can be challenged, and so Sanjay can see
what happened to his work.

Source: `interview-preparation-module.zip`, received 21 Dec 2026.
His stack: Hono 4 + Prisma 5 + React 18/Vite + JWT + GroqCloud + Judge0.
Target: Next.js 16 App Router + Prisma 7 + Better Auth + Gemini.

Nothing was copied across unchanged — his was a standalone server with its own
users, auth and database. Every endpoint became a server action or route
handler on our schema. His 106 endpoints across 8 route files, 11 services and
13 pages map onto what is described below.

## 1. Ported in full

These are his, and the behaviour is his.

| Area | His code | Where it lives now |
|---|---|---|
| Written tests | `routes/tests.ts` (11 endpoints) | `src/server/prep/tests.ts` |
| Mock interviews | `routes/interviews.ts` (8), `services/interviewEngine.ts` | `src/server/prep/interviews.ts` |
| CV parsing | `services/resumeParser.ts` | `src/server/prep/resume.ts` |
| Retrieval (RAG) | `services/rag/*` (3 files) | `src/server/prep/rag.ts` |
| AI plumbing | `services/llm/*`, `services/aiFeedback.ts` | `src/server/prep/ai.ts`, `prompts.ts` |
| Admin CRUD | `routes/platform.ts` (53) | `src/server/actions/prep-admin.ts` |
| Aptitude bank | his 4 generators | `prisma/seed-prep.ts`, 1000 questions |

His aptitude generators were carried over intact — the arithmetic, the
distractor logic and the explanation text are all his. Only a character
encoding fault was fixed (`Ã—` to `×`).

## 2. Changed on the way in

Each of these is a departure from his code. The first two change what a student
is told, so they matter most.

### 2.1 Unscored interviews are labelled, not invented

His fallback, when the AI reviewer was unavailable, scored answers by word
count. A long answer could score 88/100 on length alone.

Ours shows the round as not marked, explains why, keeps the transcript, and
offers to mark it again later. A student acting on a fake 88 is worse off than
one told honestly that the round could not be marked.

### 2.2 CV recommendations are computed, not hardcoded

His `/resumes/:id/analyze` returned a fixed list: every student got the same
role fit ("Software Engineer, 55%") and the same three market trends,
regardless of their CV.

Ours scores six named groups out of 100 — machine readable, contact details,
proof of work, expected sections, skill keywords, evidence of impact — all
derived from the actual text, each with its own explanation. Role fit and
market trends are not shown at all, because we cannot compute them honestly
without job-market data we do not have.

### 2.3 Retrieval moved into Postgres — this is the egress fix

His retriever ran two `findMany` calls with `include: { document: true }` on
every question, pulling the entire chunk table into Node — each row carrying a
float array — then computed cosine similarity in JavaScript.

Ours uses pgvector with an HNSW index and `<=>` in SQL, returning only the top
matches. Verified with `EXPLAIN`: index scan, no sequential scan. Same for test
question selection, which he loaded in full to shuffle in Node.

This is the single largest change and the main answer to the Neon egress
problem.

### 2.4 Other behavioural changes

| Change | His version | Ours | Why |
|---|---|---|---|
| Test timer | client-counted | server-authoritative, 30s grace, cron expiry | a reload reset his counter; a paper could also be left open forever |
| Marking | sequential writes | one transaction | a crash mid-submit left a half-marked paper |
| Explanations | generated during submit | generated lazily on the review page | submit was slow and could fail on an AI timeout |
| Deleting a question | hard delete | retired if answered | deleting changed the scores on papers already sat |
| LLM provider | Groq + HuggingFace + OpenAI + Gemini | our existing Gemini wrapper | reuses model rotation, 429 handling and usage metering; one less vendor |
| Embeddings | mixed providers | Gemini 768-dim, local hashing fallback | one dimension, so the index stays consistent |
| Prompt injection | none | tag wrapping, override-phrase redaction, preamble | a CV is untrusted text and reaches the model |
| AI consent | recorded, not enforced | enforced — no consent, nothing sent, nothing indexed | it was a checkbox with no effect |
| Resume ownership | `findUnique` by id only (`resumes.ts:175`) | owner checked on every read | one student could read another's CV |
| CORS | `CORS_ALLOW_ALL_ORIGINS=true` default | not carried over | N/A on a single origin, and an unsafe default |

## 3. Left out

### 3.1 Coding Arena — your decision

`routes/coding.ts` (12 endpoints), `services/judge0.ts`, `CodingArena.jsx` and
four models. Parked, not deleted: running untrusted code needs Judge0, which is
a monthly bill and an AGPL question. Everything needed to revive it is in his
archive.

### 3.2 Replaced by what we already have

| His | Ours |
|---|---|
| `User`, `Profile`, `BlacklistedToken`, `PasswordResetOTP`, JWT middleware | Better Auth |
| `Subscription`, `UsageRecord` | entitlements and usage tracking |
| `PlatformResource` + `/resources/` | our `Resource` table — interview reports now recommend real Destiny Dots resources, matched on topic |
| `services/storage.ts` | our R2/S3 layer |
| Separate `Analytics`, `History`, `Results` pages (4 endpoints) | folded into the hub and each module's own list — same numbers, fewer screens |

### 3.3 Dropped on merit, and what you lose

| Feature | Why | Cost of adding it back |
|---|---|---|
| PDF export of the interview report (`services/pdfReport.ts`) | we already generate PDFs for invoices; nobody asked for this one | small — half a day |
| Bulk question upload from CSV/XLSX (`/admin/questions/bulk-upload`) | needs `xlsx@0.18.5`, which is unmaintained and carries a prototype-pollution advisory (GHSA-4r6h-8v6p-xvw6) | moderate — use a maintained parser |
| Manual CV entry (`/resumes/manual`) | a student types their CV into a form instead of uploading | small |
| JD upload as a file (`/resumes/parse-jd-file`) | ours is paste-only | small, parser already there |
| Interview flagging and moderation (`/admin/flagged-interviews`) | no moderation workflow yet | small |
| `rag-preview`, `reindex`, `groq-test` admin endpoints | developer tools; the reindex script covers it | n/a |
| CV download (`/resumes/:id/download`) | file is stored, no UI exposes it | small |

### 3.4 Not in the archive at all

Nine files his code imports but the zip does not contain: `routes/auth.ts`,
`routes/profile.ts`, and the frontend's `Landing`, `Login`, `Signup`,
`ForgotPassword`, `Profile`, `AdminDashboard`, `AdminUsers`.

The auth ones do not matter — we have Better Auth. **`AdminDashboard.jsx` and
`AdminUsers.jsx` are worth asking him for**, in case his admin screens show
something ours do not.

His README is also stale: it describes Django REST Framework, SQLite and
Anthropic, none of which the code uses. The code was trusted over the README.

## 4. Still open

- **Ownership.** No signed copyright assignment from Sanjay. See
  `INTERVIEW_MODULE_IP_AUDIT.md`. This blocks merging to `main`.
- **AI paths untested against the real API.** No Gemini key locally, so every
  AI call fell back. Schemas and validators are tested; the round-trip is not.
