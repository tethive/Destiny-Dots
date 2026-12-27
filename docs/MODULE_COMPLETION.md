# Interview prep — module completion and test record

**Branch:** `interview-prep-rebuild` · **Last verified:** 22 December 2026

Every figure here came from running the thing described, on this machine,
against the seeded database. Where something is untested, it says so and why.

---

## 1. What is complete

| Module | Routes | State |
|---|---|---|
| Hub | `/interview` | **Complete** |
| Written tests | `/interview/tests`, `/tests/[id]`, `/tests/[id]/review` | **Complete** |
| Mock interview | `/interview/mock`, `/mock/[id]`, `/mock/[id]/report` | **Complete**, marking needs the AI key |
| CV review / ATS | `/interview/cv` | **Complete** |
| Progress & insights | `/interview/progress` | **Complete** |
| Bookmarks | `/interview/bookmarks` | **Complete** |
| Prep packs | `/interview/packs` | **Complete** |
| Admin — bank | `/admin/interview`, `/questions` | **Complete** |
| Admin — quality | `/admin/interview/quality` | **Complete** |
| Admin — packs | `/admin/interview/packs` | **Complete** |
| Exports | `/api/prep/export/[kind]`, `/api/prep/report/[id]/pdf` | **Complete** |

15 pages, 2 API routes.

---

## 2. Test record

### Automated

`npm run prep:smoke` — **137 checks, all passing.** Covers paper generation,
marking, negative marking, auto-submit, RAG indexing and retrieval, cascade
deletes, ATS scoring, rate limits and CSV shape.

`npx tsc --noEmit` 0 errors · `npx eslint .` clean · `npm run build` compiles.

### Written tests — full paper, end to end

Started a 10-question quantitative paper and sat it through the UI.

- Timer counted from 09:59; "N of 10 answered" tracked every keystroke.
- Keyboard entry (A–D, arrows) worked; answers could be changed and cleared.
- Submit raised a confirmation naming the unanswered count and warning that
  blanks are safer than guesses.
- **Marking verified by hand:** 6 correct, 4 wrong. 6 − (4 × 0.25) = **5 of 10
  marks = 50%**, which is what the review page showed. Accuracy 60%.
- Time read "1 min of 10 min allowed" — the server-side duration, not a client
  counter that a reload would reset.
- Weak topics surfaced ("Permutations & Combinations", "Time & Work"), gated at
  three answers before a topic counts.
- Every question showed the right answer and a worked explanation.

### Mock interview

- Started an 8-question technical round; timer 24:59.
- Answered question 1; the transcript kept the question and the answer, and the
  round advanced to question 2 with a follow-up.
- "End and get report" warned it would be **flagged as a partial round**.
- Without the AI key the report said so plainly rather than inventing a score:
  *"we would rather show you nothing than a score we cannot stand behind."*
  The transcript was preserved and can be re-marked later.

### CV review / ATS

- Uploaded a 2 KB PDF. **ATS score 94**, matching the command-line run exactly.
- 14 skills found, 2 fixes suggested, every check itemised with its sub-score.
- Pasted a DevSecOps job description: **40% match**, naming Python, SQL, Docker
  and Git as present and Kubernetes, Terraform, Linux, Kafka, CI/CD and
  Cryptography as absent.
- **All six missing skills resolved to real dots** with working links, free
  dots badged. One link was followed through to
  `/learn/mlops-engineer/125` — "Infrastructure-as-Code with Terraform",
  Dot 125 of 143, correctly gated behind the paywall.

### Exports

| Export | Result |
|---|---|
| `/api/prep/export/tests` | 200, `text/csv; charset=utf-8`, CRLF, BOM `ef bb bf`, filename dated |
| `/api/prep/export/bookmarks` | 200, same shape |
| `/api/prep/report/[id]/pdf` | 200, `%PDF-1.3`, 5,323 bytes, 2 pages |
| Another user's report id | **404** — authorisation holds |

CSV cells beginning `=`, `+`, `-` or `@` are prefixed with a quote so a
spreadsheet cannot execute them.

### Admin

- Bank: 1,000 questions live; search `permutations` returned **83 matches**.
- A question used in a past paper is **retired, never deleted**, so a student's
  review never changes under them.
- Quality: open reports, "likely wrong" (<25% correct) and "too easy" (>97%)
  all computed.
- Packs: all 5 seeded packs listed and editable; bulk CSV import present.

---

## 3. What is not finished

| Item | Why | Cost to finish |
|---|---|---|
| **AI marking untested against the real API** | No `GEMINI_API_KEY` is configured. Every AI path degrades honestly and was tested in that state, but none has been run against Google's service. | Add the key, then re-run a mock round and a CV review. |
| **Coding arena** | Deferred by your decision. Judge0 execution, test cases, submissions. | A module of its own. |
| **Voice answers** | Sanjay's build had a browser-speech input. Dropped: it needs a licence review and adds no marking signal. | Small, if wanted. |
| **9 files missing from the archive** | `AdminDashboard.jsx`, `AdminUsers.jsx` and 7 others were not in the zip. | Ask Sanjay. |

---

## 4. Blocker before this merges to `main`

**There is no signed copyright assignment from Sanjay.** Under the Copyright
Act 1957 the author owns the work by default (s.17), and an assignment is only
valid in writing and signed (s.19). Until that exists, this branch should not
merge. See `docs/INTERVIEW_MODULE_IP_AUDIT.md`.

---

## 5. One fix this testing found

Account deletion did not remove interview-prep data. The prep tables cascade
from `User`, but `deleteMyAccount` **anonymises** that row rather than deleting
it — so nothing cascaded, and CVs, parsed personal details, interview
transcripts, test history and embeddings survived account closure, along with
the CV file in object storage.

Fixed in `src/server/actions/account.ts` and verified: 1 attempt, 10 answers,
1 session, 3 messages, 1 upload and 1 parsed row were removed, while the shared
bank (1,000 questions, 5 packs) was untouched. See `docs/DATA_HANDLING.md`.

---

## 6. Verified against the real Gemini API — 27 December 2026

Until this date every AI path had only ever run in its degraded, keyless state.
With a real key the following were exercised end to end and now pass: the mock
interview (questions, follow-ups, marking, report), the CV review through the
browser (upload, ATS score, strengths, rewrites, role fit, learning links), and
semantic retrieval. The AI-only branch of `npm run prep:smoke` executed for the
first time and passes.

Four bugs were found by running it that reading the code had not shown. They are
recorded in `AI_COST_CONTROL.md` §7, and briefly:

1. The embedding model had been shut down by Google eleven months earlier.
2. The relevance threshold admitted every query, relevant or not.
3. `dimensionScores` was declared as an empty object, so the configurable rubric
   silently did nothing.
4. The "where to learn what you are missing" block never fired on AI-written
   gaps, because it matched them as whole phrases and the AI writes prose.

### Still not exercised

- Practice tests and the admin pages have not been re-run since these changes.
  The interview, report, CV and retrieval paths have.
- Reports link no resources locally: the local database has no `Resource` rows
  at all, since all 748 live in Neon. Untested rather than broken.
- Razorpay gating remains paused at the user's request.

---

## 7. Merged to main — 27 December 2026

The copyright assignment from Sanjay was confirmed signed, which was the one
blocker holding this off `main`. See `INTERVIEW_MODULE_IP_AUDIT.md` §1.

Note that the commit message on 7506028 still reads "DO NOT MERGE TO MAIN until
Sanjay has signed a copyright assignment". That was true when it was written and
the history is left alone; this section is the record that the condition was met.
