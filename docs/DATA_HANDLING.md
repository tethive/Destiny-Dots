# Data handling — what Destiny Dots holds, where it goes, and how it is erased

**Written:** 22 December 2026 · **Scope:** the whole application, not only
interview prep.

India's Digital Personal Data Protection Act 2023 applies to you: you decide
why and how this data is processed, so you are the Data Fiduciary. The duties
that follow from that are notice, purpose limitation, erasure on request, and
accountability for anyone you pass data to. This document is the inventory
those duties need.

---

## 1. Personal data this application stores

| What | Where | Collected when | Sensitivity |
|---|---|---|---|
| Name, email, verified flag | `User` | Sign-up | Identifying |
| Password hash, OAuth tokens | `Account` | Sign-up / Google sign-in | **Credential** |
| Session tokens, **IP address**, user agent | `Session` | Every sign-in | **Identifying** |
| Email verification and reset tokens | `Verification` | On request | Credential |
| Stage, domains, weekly hours, goals | `Profile` | Onboarding quiz | Preference |
| Enrolments, completed dots, bookmarks, quiz attempts | `Enrollment`, `Progress`, `Bookmark`, `QuizAttempt` | Using the product | Behavioural |
| Resume builder content | `Resume` | Typed by the student | Identifying |
| Order and subscription status, amounts | `Order`, `Subscription`, `Invoice` | Payment | Financial record |
| Seller bank/UPI details for payouts | `SellerProfile`, `Payout` | Marketplace selling | **Financial** |
| Contact form messages | `ContactMessage` | Contact form | Identifying |
| Admin actions | `AuditLog` | Admin activity | Accountability |

### Added by interview prep

| What | Where | Sensitivity |
|---|---|---|
| **The CV file itself** (PDF/docx) | Object storage, key in `ResumeUpload.fileKey` | **Identifying** |
| **Full extracted CV text** | `ResumeUpload.rawText` | **Identifying** |
| **Parsed name, email, phone, city, skills, education** | `ResumeParsed` | **Identifying** |
| ATS score and per-check breakdown | `ResumeUpload.atsScore`, `ResumeParsed` | Derived |
| Job descriptions the student pastes | `ResumeParsed.jdAnalysis` | Low |
| **Interview transcripts** — every question and answer | `InterviewSession`, `InterviewMessage` | **Identifying** |
| Interview reports and rubric scores | `InterviewReport` | Derived |
| Test attempts, every answer, timings | `TestAttempt`, `TestAnswer` | Behavioural |
| Saved and reported questions | `TestQuestionBookmark`, `TestQuestionReport` | Behavioural |
| **Vector embeddings of CV text** | `RagDocument`, `RagChunk` | **Derived from identifying data** |

Embeddings are not anonymous. They are computed from the CV and are
specific to it, so they are personal data and must be erased with it.

---

## 2. Who else receives data

| Processor | What reaches them | Where | Notes |
|---|---|---|---|
| **Neon** | The entire database | Configured region | Your main processor |
| **Vercel** | All traffic, request logs | `sin1` (Singapore) | Hosting |
| **Cloudflare R2** | CV files, project ZIPs, uploads | Configured region | Object storage |
| **Razorpay** | Name, email, amount | India | **Card/UPI/bank details never reach us** |
| **Resend** | Email address, message body | US | Transactional email |
| **Cloudflare Turnstile** | IP, browser signals | Global | Bot check |
| **Google** (OAuth) | Email, name, picture | Global | Only if the student signs in with Google |
| **Google Gemini** | **CV text, interview answers** | Google's regions | **Only with per-CV consent — see §4** |
| Adzuna, Jooble, Remotive, DEV, Hacker News | Nothing personal | — | Outbound fetches only |

**Two of these are cross-border transfers of identifying data** — Resend (US)
and Gemini. The DPDP Act permits transfers except to countries the government
blacklists, but your notice should name them.

---

## 3. Erasure

### What `deleteMyAccount` now does

It refuses while an active subscription, an open dispute or unpaid seller
earnings exist, requires typing `DELETE`, and requires a sign-in **within the
last 15 minutes** so a borrowed open laptop cannot close the account.

It then deletes, in one transaction: sessions, OAuth accounts, verification
tokens, profile, resume-builder content, enrolments, progress, bookmarks, quiz
attempts, saved jobs, waitlist entries, entitlements, contact messages, seller
profile, unsold projects — **and all interview-prep data**: test attempts and
answers, interview sessions, messages and reports, CV uploads and parsed
fields, RAG documents and chunks, saved and reported questions. CV files and
unsold project files are then deleted from object storage.

### The `User` row is kept, anonymised

Name becomes "Deleted user", email becomes `deleted-<id>@deleted.invalid`, and
`deletedAt` is set. This is deliberate: invoices and projects other people
bought must still resolve. Tax law requires keeping payment records, and the
DPDP Act allows retention for a legal obligation.

### A gap this audit found and fixed

**Interview-prep data used to survive account deletion.** Those tables cascade
from `User`, but because the row is anonymised rather than deleted, no cascade
fired. A student could close their account and leave behind their CV file,
its full text, their parsed name, email, phone and city, every interview
transcript, and the embeddings — indefinitely.

Fixed on 22 December 2026 and verified against a real account: 1 test attempt,
10 answers, 1 interview session, 3 messages, 1 CV upload and 1 parsed row were
removed, with the shared question bank untouched.

### Automatic retention

| Data | Rule |
|---|---|
| Imported job listings | Deleted 30 days after posting; unapproved imports purged at 30 days |
| Stale test attempts | Expired by the daily maintenance cron |
| Stale interview sessions | Same |
| AI response cache | Pruned by the same cron |
| Everything else | **Kept until the account is deleted** |

---

## 4. Consent

**Interview prep is the only place that asks.** `ResumeUpload.aiConsent` is
per-CV and defaults to **false**. With it off, the CV is scored for ATS
readability entirely on your own servers and nothing is sent to Google.
Turning it off afterwards deletes the derived embeddings.

That is the right design and it is worth keeping as the pattern: AI processing
is opt-in, per item, and reversible.

---

## 5. What still needs doing

These are yours to decide, not code changes I should make unannounced.

1. **The privacy policy does not cover interview prep.** It lists "Resume
   builder content" and nothing else. It does not mention uploaded CV files,
   text extraction, parsing of name/email/phone/city, ATS scoring, interview
   transcripts, embeddings, or Gemini. A draft is in §6 — it needs your
   sign-off because it is legal text.
2. **There is no "download my data" feature.** The DPDP Act gives students the
   right to access their data. Today that would be a manual database query.
   Everything needed already exists — the CSV exports in interview prep show
   the shape.
3. **No retention limit on audit logs or sessions.** Neither is purged.
4. **Turn on Neon usage alerts** so you learn about a problem before the site
   stops. I cannot reach your Neon console.
5. **Grievance officer.** The DPDP Act requires you to publish one. The contact
   page lists an email and phone but does not name the role.

---

## 6. Draft text for the privacy policy

Add to "What we collect":

> **Interview preparation** — if you use interview prep, we store the CV you
> upload, the text we extract from it, and the contact details, skills and
> education we identify in it; your written-test answers and scores; and the
> transcripts of any mock interviews you sit.

Add to "How we use it":

> To score your CV for applicant-tracking readability, to compare it with job
> descriptions you paste in, to mark your practice tests and mock interviews,
> and to point you at the parts of our roadmaps that cover what you are
> missing.

Add to "Sharing":

> **Artificial intelligence.** If — and only if — you tick the box on an
> uploaded CV, we send its text to Google Gemini so it can suggest
> improvements and mark mock interviews. You can untick it at any time, which
> deletes what we derived. With the box unticked, your CV is scored entirely
> on our own servers and is never sent to Google.

Add to "Retention":

> You can delete your account from Settings. Doing so removes your CV, its
> text, everything we parsed from it, your test history and your interview
> transcripts, including the uploaded file itself. We keep payment records
> where tax law requires it, under an anonymised account.
