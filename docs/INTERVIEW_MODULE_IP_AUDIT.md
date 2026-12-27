# Interview Preparation Module — Copyright / IP / Licence Audit

**Source reviewed:** `interview-preparation-module.zip` (240 KB, 77 files, dated 18–19 Dec 2026)
**Reviewed:** 21 Dec 2026
**Verdict:** Clear to integrate on licence grounds, **after** one paperwork item is closed (§1).
No copied third-party content, no copyleft dependencies, no embedded secrets.

---

## 1. Ownership of the code itself — RESOLVED

> **Cleared 27 December 2026.** The repository owner confirmed that Sanjay has
> signed the copyright assignment, and the module was merged to `main` on that
> basis. The requirement below is kept for the record; it is what the signed
> document needs to cover. **Keep the signed copy somewhere durable** — the
> assignment is the only thing standing between this code and a later dispute,
> and an audit or an acquirer will ask to see it, not to be told about it.

### What was required

| Check | Finding |
|---|---|
| `LICENSE` / `NOTICE` / `AUTHORS` file | **Absent** |
| Copyright header in any source file | **Absent** |
| Contributor assignment or work-for-hire agreement | **Not in the archive** |

Nothing in the archive states who owns the work or on what terms Destiny Dots may use it.
Under Indian copyright law (Copyright Act 1957, s.17) the **author owns the work by
default**. An independent contractor or a collaborator is *not* covered by the
employer-ownership exception — a verbal "you can use it" is a bare licence, revocable
and unprovable.

**What the assignment must cover:** transfer of copyright from Sanjay in
the module to Destiny Dots (or its owning entity), covering source, schema, question
banks and prompts, with a warranty that the work is original and not copied from an
employer or another project. s.19 of the Act requires an assignment to be **in writing
and signed**. Email with a scanned signature is enough.

Also add, on merge: a `LICENSE`/copyright header in the repo and a line in the commit
message crediting Sanjay as the original author of the module.

---

## 2. Question banks and problem statements

### 2.1 Aptitude bank (`prisma/seed-aptitude-1000.ts`) — CLEAN
Not a copied bank. The file is a **generator**: `generateQuantitative()` and siblings build
~1,000 questions from parameterised templates with computed numbers, computed distractors
and a `rotateOptions()` helper that moves the correct answer between A–D. Explanations are
written in code. Nothing is lifted from IndiaBix, R.S. Aggarwal or similar.

Mathematical facts and standard problem *types* (trains, percentages, syllogisms) are not
copyrightable — only a particular author's wording and selection is, and none is reproduced.

### 2.2 Coding bank (`prisma/seed-coding-bank.ts`) — LOW RISK, ONE RECOMMENDATION
Contains ~20 problems whose **titles match LeetCode's well-known set** — "Two Sum",
"Valid Parentheses", "Reverse String", and so on.

What was checked:
- **Statements are re-written**, not copied. They are reframed as stdin/stdout console
  problems ("print the 0-based indices…", "First line: n and target") which LeetCode's
  function-signature statements are not.
- **Test cases, constraints, hints and starter code are original** to this file.
- No LeetCode branding, logos, editorial text or links appear anywhere in the archive.

Risk assessment: short titles are generally outside copyright (they are not original
expression), and these are decades-old classic exercises that predate LeetCode — "Two Sum"
appears in *Programming Interviews Exposed* and CLRS-era material. LeetCode's Terms of
Service forbid scraping *their* content; nothing here was scraped.

**Recommendation (cheap insurance):** rename the handful of titles that are most strongly
associated with one site — e.g. "Two Sum" → "Pair With Target Sum", "Valid Parentheses" →
"Balanced Bracket Check". Keeps the problems, removes the only thing that visually ties
them to a competitor. Slugs change with them, so do it before the first seed run.

### 2.3 Interview question bank (`prisma/seed.ts`) — CLEAN
Behavioural and technical questions are generic ("Tell me about a time…", "Explain the
difference between…"). No sourced set.

---

## 3. Third-party content references

| Reference | Where | Assessment |
|---|---|---|
| `roadmap.sh/system-design` | `prisma/seed.ts:493` — a seeded resource link | **Link only, which is fine.** But roadmap.sh content is **CC BY-NC-SA 4.0 — non-commercial**. Destiny Dots is a paid product, so never mirror, embed or copy roadmap.sh material into our own resource pages. Outbound links carry no licence obligation. |
| Google Fonts CDN (Inter, JetBrains Mono, Plus Jakarta Sans) | `frontend/index.html:7-9` | Fonts are SIL OFL — free commercially. **But the CDN link sends every visitor's IP to Google**, which our privacy policy does not currently cover and which European regulators have ruled against. Moot after integration: the host app self-hosts Geist via `next/font`, and these three fonts get dropped. |
| Judge0 (`https://ce.judge0.com`) | `src/services/judge0.ts` | **Needs a decision — see §5.** |
| Hugging Face Inference API | `src/services/rag/embeddings.ts:74` | Free tier, ToS-bound, no content licence issue. |
| Google Gemini embeddings | `src/services/rag/embeddings.ts:138` | Fine; host already uses Gemini. |
| GroqCloud (`openai/gpt-oss-20b`) | `src/services/llm/index.ts` | Model is Apache-2.0. Commercial use permitted. |

No images, fonts, icons, audio or binary assets are bundled — the archive is **code only**
(77 files: `.ts`, `.tsx`, `.js`, `.jsx`, `.json`, `.md`, `.css`, `.html`, plus `schema.prisma`
and two `.env.example`). So there is no stock-photo or icon-set exposure to clear.

---

## 4. Dependency licences — CLEAN

Every one of the 189 licence-bearing packages in the lockfile is permissive. No GPL, no
AGPL, no LGPL, no SSPL, no "non-commercial" or "source-available" licence anywhere in the
tree:

| Licence | Packages |
|---|---|
| MIT | 159 |
| Apache-2.0 | 19 |
| BSD-2-Clause | 5 |
| BSD-3-Clause / BSD / ISC / 0BSD | 3 |
| PSF-2.0 (`argparse`) | 1 |
| MIT OR GPL-3.0-or-later (`jszip` — we take MIT) | 1 |
| MIT AND Zlib (`pako`) | 1 |

Direct dependencies worth naming: `pdf-parse` 1.1.4 (MIT), `mammoth` 1.13.1 (BSD-2),
`pdfkit` 0.15.2 (MIT), `groq-sdk` 0.9.1 (Apache-2.0), `bcryptjs` 2.4.3 (MIT),
`xlsx` 0.18.5 (Apache-2.0), `zod` 3.25.76 (MIT), Prisma 5.22.0 (Apache-2.0).

**Two maintenance flags, not licence problems:**

- **`xlsx@0.18.5`** — SheetJS left npm after this release; the npm copy is unmaintained and
  carries a prototype-pollution advisory (GHSA-4r6h-8v6p-xvw6) plus a ReDoS advisory. It is
  only used to parse admin bulk-question uploads. Replace with `exceljs`, or pull SheetJS
  from its own CDN registry, before the admin upload goes live.
- **`bcryptjs@2.4.3`** — only needed by Sanjay's own JWT auth, which we are discarding in
  favour of Better Auth. Drops out during integration.

---

## 5. Judge0 — the one genuine licensing decision

The Coding Arena executes student code by POSTing it to `https://ce.judge0.com`.

- **The public endpoint is not licensed for production.** It is a free demo instance, rate
  limited, with no uptime guarantee, and Judge0's own docs tell you not to build on it.
- **Self-hosting Judge0 means AGPL-3.0.** Judge0 relicensed to AGPL at v1.13. Running a
  modified copy that users reach over a network triggers the obligation to offer that
  modified source. Running it *unmodified* as a separate service does not reach into
  Destiny Dots' own code, but it is a licence most companies prefer to keep at arm's length.
  It also needs privileged Docker with cgroup access, so it cannot run on Vercel — it needs
  a VPS.
- **The hosted plan (RapidAPI) avoids AGPL entirely** — you are a customer of a service, not
  a distributor of software. Roughly ₹1,000–1,700/month at the entry tier.

Three ways forward, in order of how much they cost us:

1. **RapidAPI Judge0 paid tier** — least work, no licence exposure, predictable bill.
2. **Swap the runner for Piston** (MIT, self-hostable without AGPL) or a sandbox provider
   such as E2B — a contained change, `judge0.ts` is one isolated file behind a clean
   interface.
3. **Ship without the Coding Arena** in phase 1 and add it once there is revenue.

This is a product/cost call, not a legal blocker. Flagging it as the item that needs
your decision.

---

## 6. Secrets, privacy and security sweep

| Check | Result |
|---|---|
| Hardcoded API keys, tokens, Razorpay keys | **None.** Clean across `src/`, `frontend/src/`, `prisma/`. |
| Raw SQL / injection surface | **None** — no `$queryRaw` or `$executeRaw` anywhere. |
| Ownership scoping (IDOR) | **Good.** Routes consistently scope with `findFirst({ where: { id, userId } })` across resumes, interviews and coding sessions. One to re-check during the port: `src/routes/resumes.ts:175` uses `findUnique({ where: { id: existingResumeId } })` with no `userId` guard. |
| Prompt-injection defence | Present — `SECURITY_PREAMBLE` is prepended to LLM calls that handle resume text. |
| `CORS_ALLOW_ALL_ORIGINS="true"` default | Insecure default in `.env.example`. Irrelevant after integration — same-origin under Next.js, and the Hono CORS layer is discarded. |
| OTP returned in the API response (`demo_otp`) | Documented in the README as a demo shortcut. The file implementing it (`src/routes/auth.ts`) is **not in the archive**, and we are keeping Better Auth, so this never ships. |
| Student resume PDFs stored in Postgres (`Resume.fileData Bytes?`) | Not a licence issue but a storage and privacy one — must move to Cloudflare R2 on integration, matching how the rest of the app handles uploads. Feeds directly into the Neon egress question. |

---

## 7. Archive completeness — 9 files missing

The archive does not build as shipped. `src/app.ts` imports two route modules that are not
present, and `frontend/src/App.jsx` imports seven page components that are not present:

| Missing | Needed for integration? |
|---|---|
| `src/routes/auth.ts` | **No** — replaced by Better Auth |
| `src/routes/profile.ts` | **No** — replaced by the existing settings page |
| `frontend/src/pages/Landing.jsx` | No — we have a marketing site |
| `frontend/src/pages/Login.jsx` | No |
| `frontend/src/pages/Signup.jsx` | No |
| `frontend/src/pages/ForgotPassword.jsx` | No |
| `frontend/src/pages/Profile.jsx` | No |
| `frontend/src/pages/AdminDashboard.jsx` | **Worth asking for** — the admin surface gets rebuilt in our admin shell, but his screens show the intended UX for ~60 admin endpoints |
| `frontend/src/pages/AdminUsers.jsx` | Same |

Seven of the nine are things we were going to throw away anyway. Worth asking Sanjay for the
two admin screens, and for confirmation that nothing else was trimmed.

Separately: **the README is stale.** It describes a Django REST Framework backend with
SQLite and the Anthropic API, seeded via `python manage.py seed_data`. The actual code is
Hono + Prisma 5 + PostgreSQL + GroqCloud. Ignore the README; trust the code.

---

## 8. Summary

| # | Item | Status |
|---|---|---|
| 1 | Written IP assignment from Sanjay | **Signed — confirmed 27 Dec 2026** |
| 2 | Rename LeetCode-associated problem titles | Recommended |
| 3 | Never mirror roadmap.sh content (NC licence) | Note for content team |
| 4 | Decide Judge0 hosting (RapidAPI / Piston / defer) | **Your decision** |
| 5 | Replace `xlsx@0.18.5` before admin bulk upload ships | Before launch |
| 6 | Drop Google Fonts CDN | Automatic on integration |
| 7 | Move resume files to R2, out of Postgres | During integration |
| 8 | Re-check `resumes.ts:175` ownership guard | During integration |
| 9 | Ask Sanjay for the 2 admin screens + confirm nothing else trimmed | Nice to have |

Nothing here stops the integration. Item 1 is paperwork that should be closed before the
code lands in `main`; item 4 decides whether the Coding Arena ships in phase 1.
