# Database: limits, the egress problem, and whether to leave Neon

Written 21 December 2026, against the live code and a copy of the data.
Every figure below marked "measured" came from running the query, not from an
estimate.

## 1. What Neon's free plan actually gives you

From Neon's own docs and its 2 October 2026 changelog:

| Limit | Free plan |
|---|---|
| Storage | 1 GB per project, 20 GB across the account |
| Compute | 100 CU-hours per project per month, autoscaling to 2 CU |
| **Network transfer (egress)** | **5 GB per project per month** |
| Idle behaviour | scales to zero after 5 minutes, cannot be disabled |
| Projects / branches | 100 projects, 10 branches each |
| Restore history | 6 hours, up to 1 GB of change history |

Two of these explain an outage rather than a slowdown:

- **Hitting the egress or compute allowance suspends compute until the next
  billing period.** Not throttled — suspended. Every query fails, so every page
  that touches the database returns an error. That is a site that is down, and
  it stays down until the month rolls over or you upgrade.
- **Hitting the storage cap blocks writes**, so reads keep working while
  sign-ups, payments and progress silently fail.

The 1 GB storage figure is recent — it was 0.5 GB until October 2026, and a lot
of comparison articles still quote the old number.

## 2. What was eating the egress

### 2.1 The catalogue, on four of your busiest pages — measured

`getPublishedPaths()` in `src/server/catalog.ts` used an include that pulled
every published path, **every dot**, every dot-resource join row and **every
full resource row**.

Measured against your current data: **1,659 KB per call**, 34 paths, 3,819
dots, 539 ms.

It was called by:

| Page | Why it is hot |
|---|---|
| `/dashboard` | the page every student lands on after login |
| `/my-paths` | main navigation |
| `/explore` | main navigation |
| `/resume` | the resume builder |

`cache()` around it is React's per-request cache, so it does **not** persist
between requests. Every page view re-ran it.

At 1.66 MB a view, **about 3,000 page views would consume the entire 5 GB
monthly allowance** — and then Neon suspends compute. Three thousand page views
is a few hundred students using the site for a week.

This is, in my view, the most likely cause of the site going down, and it has
nothing to do with the interview module.

Worse, `getMyPaths()` fetched all 34 paths and then **discarded every path the
student was not enrolled in**. A student enrolled in two paths was pulling 34.

### 2.2 The interview module as it arrived — would have made it worse

Sanjay's `src/services/rag/retriever.ts` ran two `findMany` calls with
`include: { document: true }` on **every question asked**, pulling the whole
chunk table into Node to compute cosine similarity in JavaScript.

Measured on your chunk table: **583 B of text per row, but 3,435 B for the
embedding** — so 86% of each row's bytes are a vector that only exists to be
compared. At a realistic 2,000 chunks that is roughly **8 MB per question
asked**. About 600 questions would have exhausted the free allowance on its own.

His `/tests/start` did the same thing differently: it loaded the whole question
bank into Node to shuffle it. Measured: 1,000 rows at 293 B each, **293 KB per
test started**.

## 3. What I changed, and what it saved

### 3.1 The catalogue — fixed today

Three queries sized for their actual job, in `src/server/catalog.ts`:

- `getEnrolledPaths(ids)` — only the paths a student is enrolled in, dots
  trimmed to the fields the pages read.
- `getPublishedPathsForBrowse()` — all paths, but only dot `id` and `title`,
  which is all Explore needs to search and count.
- `getPublishedPathsMinimal()` — all paths with only dot `id` and `hours`, for
  the recommendation pass.

Measured, same data:

| Page | Before | After | Saving |
|---|---|---|---|
| `/dashboard` (2 enrolled paths) | 1,659 KB | 299 KB | **82%** |
| `/explore` | 1,659 KB | 339 KB | **80%** |
| `/my-paths`, `/resume` | 1,659 KB | 72 KB | **96%** |

The full include still exists and is still used by the path detail pages, which
genuinely render resources.

### 3.2 Retrieval — fixed during the port

Moved into Postgres with pgvector and an HNSW index, returning only the top
matches and never selecting the embedding column. Verified with `EXPLAIN
(ANALYZE, BUFFERS)` on your data:

```
Limit  (cost=64.25..67.59 rows=25 width=72) (actual time=3.012..3.035 rows=5)
  Buffers: shared hit=82
  ->  Index Scan using "RagChunk_embedding_idx" on "RagChunk"
        Order By: (embedding <=> '[...]'::vector)
        Index Searches: 1
  Execution Time: 3.133 ms
```

Index scan, 82 buffers, 3 ms. Per question this is about 15 KB instead of
roughly 8 MB — **two to three orders of magnitude**, and it stops growing with
the size of the knowledge base. Test paper selection is likewise done in SQL:
roughly 6 KB per test instead of 293 KB.

## 4. What I have not fixed

- **Resources are not attached to dots yet** (measured: 0 dot-resource rows).
  Once they are, the path detail pages will carry real weight. They are the
  right place for it, but watch them.
- ~~**`priceFor()` throws when a price row is missing**~~ — **fixed, 21 Dec
  2026.** It returned null instead, so pages that merely *display* a price no
  longer 500 when a row is missing or deactivated. Display falls back to
  `defaultPrices` in `src/lib/pricing.ts`, which is the same block
  `prisma/seed.ts` writes into the database, so the figure shown is the one
  seeding would create rather than an invented number. `createOneOffCheckout`
  still refuses outright — an Order needs a real `priceId`, and guessing an
  amount to charge is never the safe failure. Verified by deleting every price
  and plan row: the roadmap and Pricing pages rendered, and checkout returned
  an error instead of an order.
- **No egress monitoring.** You find out you are over when the site stops. Neon
  can send usage alerts; turn them on.

## 5. Should you leave Neon?

### The honest answer: not yet

The free-tier numbers are not unusually mean. **Supabase's free tier gives the
same 5 GB of uncached egress** (plus 5 GB cached) on a smaller 500 MB database,
and pauses projects after a week of inactivity. Moving to Supabase to escape a
5 GB limit means moving to a 5 GB limit.

You were not over the limit because Neon is stingy. You were over it because
four pages were shipping 1.66 MB each. That is now 80–96% smaller, and the
interview module's retrieval is three orders of magnitude smaller than the
design it replaced. **Measure a month on the fixed code before paying anyone.**

### If you do outgrow it

| Option | Cost | Egress | Notes |
|---|---|---|---|
| **Neon paid** | from ~$19/mo | far higher allowance | no migration, no code change, keeps pgvector and branching |
| **Supabase Pro** | $25/mo | unified quota | bundles auth and storage you already have elsewhere — you would be paying twice |
| **Railway** | ~$15/mo Postgres | $0.05/GB metered | every byte billed; no free buffer |
| **Render** | ~$6/mo Postgres | ~100 GB included, then $0.15/GB | predictable; bandwidth terms changed in April 2026 |
| **Fly.io** | ~$38/mo managed | $0.02–0.12/GB by region | India/APAC rates are the expensive end and the sources disagree |
| **Hetzner, self-run** | ~€4–7/mo | 20 TB included | cheapest by far, but you run backups, upgrades and security yourself |
| **PlanetScale** | from $5/mo | — | no free tier since 2024 |

**My recommendation: stay on Neon and upgrade to its paid plan if and when the
measured usage justifies it.** Reasons specific to you:

1. You use **pgvector** for interview retrieval. Neon supports it; not every
   option on that list does as cleanly.
2. Your app runs on Vercel in `sin1` (Singapore). Keeping the database in the
   same region matters more for latency than the provider's name does.
3. Migrating costs you a week you do not have before launch, and the thing that
   actually broke is fixed.

Self-hosting on Hetzner is genuinely the cheapest at any volume, but it makes
you responsible for backups, patching and uptime. That is a reasonable trade
once someone owns it. It is a bad trade a month before launch.

### Source quality, stated plainly

The Neon figures are from Neon's own documentation and changelog, and I trust
them. The comparison table is drawn from third-party blogs that disagree with
each other — several of the PaaS numbers trace to a single blog, and none gave
Singapore-specific egress rates. **Confirm the current price and the Singapore
egress rate on each vendor's own pricing page before you commit money to it.**

## 5b. "Does Next.js have a built-in database, like Django?"

Short answer: **no, and Django doesn't have the one you're thinking of either.**

Django ships with **SQLite**, not MySQL. SQLite is a database that is just a
file on disk next to your code — no server, no connection string, no bill. That
is what makes it feel built in. Django also talks to MySQL and Postgres, but
those are separate servers you install and run yourself.

**Next.js and React ship with no database at all.** They are not full-stack
frameworks in Django's sense — there is no ORM, no migrations, no default
database. You choose. You already chose the standard combination for this
stack: Prisma as the ORM, Postgres as the database.

### Why the "just a file" trick doesn't work for you

SQLite needs a disk that stays put. Vercel runs your code in serverless
functions with a throwaway filesystem — each request may land on a different
machine, and anything written is gone afterwards. A SQLite file on Vercel would
lose every sign-up. So the convenience that makes Django's default pleasant is
simply not available on your hosting.

### The cloud SQLite options, and why I don't recommend them

| Option | Free tier | The catch |
|---|---|---|
| **Turso** (libSQL) | ~5 GB storage, 500M rows read, 10M rows written | billed on **rows read**, and an unindexed query reads the whole table |
| **Cloudflare D1** | 5M rows read/day, 100k rows written/day, 5 GB | same rows-read meter; queries **stop until midnight UTC** when spent |

Both meter *rows scanned*, not bytes or queries. That is a worse fit for your
app than egress, not a better one: the catalogue query that caused this whole
problem scanned 3,819 dot rows, and a bug like it would burn a rows-read budget
even faster than it burned egress. Cloudflare's own docs give the example that
`SELECT * FROM table` on a 5,000-row table counts as 5,000 rows read.

They also move you off Postgres, which means losing **pgvector** — the extension
the interview module's search depends on — and rewriting every migration.

### Also worth knowing: Vercel Postgres no longer exists

Vercel used to sell its own Postgres. **It was discontinued and all databases
were moved to Neon in December 2024.** Today Vercel's Marketplace offers Neon,
Prisma Postgres, Supabase and AWS Aurora. So you are not missing a native Vercel
option — you are already using what Vercel recommends.

### The one option genuinely worth considering: Prisma Postgres

From Prisma's own pricing pages (checked December 2026):

| | Free | Starter |
|---|---|---|
| Price | $0, no card | $10/month |
| Operations | 200,000/month | 1,000,000, then $8/million |
| Storage | 2 GB | 10 GB |
| **Data transfer** | **Unlimited, no egress fees** | Unlimited |
| pgvector | yes | yes |
| Backups | none (12h point-in-time) | daily, 7-day retention |

**"Unlimited, no egress fees" removes this entire problem class.** The meter is
operations instead — one SQL statement, counting `BEGIN`/`COMMIT`/`ROLLBACK`, so
a transaction with three inserts is five operations.

**Measured on your app:** a `/dashboard` view costs **17 SQL statements**
(counted by logging every Prisma query event and loading the page three times —
17 each time). That puts the Free plan at roughly **11,700 dashboard views a
month**, and Starter at around 58,000 for $10.

For comparison, Neon's 5 GB after today's fix allows roughly 17,500 dashboard
views. **So the two free tiers are in the same ballpark** — Prisma's advantage is
not that it is bigger, it is that the meter does not punish payload size. A page
that returns a lot of data costs the same one operation as a page that returns a
little.

Two things I could not confirm and you should check before moving:

- **Regions.** Prisma's pages say the database sits in one of six regions but do
  not list them. Frankfurt is the only one shown as an example. **If Singapore
  or Mumbai is not among them, do not move** — every query would cross half the
  planet and the latency would be worse than the bill.
- **It is a hard stop.** At 200,000 operations queries are refused until the
  next calendar month. Same failure mode as Neon, different meter.

### Verdict on alternatives

Stay on Neon for now — the leak is fixed and Neon is what Vercel recommends for
this stack. **Prisma Postgres is the one to keep in your back pocket**: you
already use the Prisma ORM, pgvector is supported, migration is low effort, and
unlimited transfer means an egress bug can never take the site down again. Check
its region list first.

Do not move to Turso or Cloudflare D1. They swap a byte meter for a rows-scanned
meter, cost you pgvector, and the interview module would have to be rebuilt.

## 5c. "What if I host on Hostinger instead of Vercel?"

This is the first option in this whole document that **removes** the problem
rather than relocating it.

### Why it is different

On a VPS you can run PostgreSQL **on the same machine as the app**. The app
talks to the database over localhost. The bytes never cross a network, so
nobody can meter them.

**Database egress becomes zero.** Not cheaper — zero. There is no allowance to
exhaust and no compute to suspend. The failure mode that took the site down
cannot occur.

A second benefit, specific to you: **Hostinger offers an India data centre for
VPS** (confirmed on Hostinger's own support page, which lists India, Indonesia
and Malaysia in Asia). You currently serve from Vercel's `sin1` in Singapore.
India-based students would see lower latency, not just a smaller bill.

### Your code is already portable

I checked. There are **no `@vercel/*` packages anywhere** in the project, no
`runtime` pins and no `preferredRegion` exports. The only Vercel-specific thing
is `vercel.json`:

- `"regions": ["sin1"]` — irrelevant off Vercel.
- `"buildCommand": "prisma migrate deploy && next build"` — runs anywhere.
- Three cron jobs (`import-updates`, `import-jobs`, `maintenance`) — these
  **would need replacing** with the VPS's own cron hitting the same endpoints.

So the move is genuinely feasible. That is unusual and worth knowing.

### Which Hostinger product — and one to avoid

| | Managed Next.js hosting | VPS |
|---|---|---|
| Price | $3.99/mo (Unlimited), $7.99/mo (Pro) | $6.49/mo (KVM 1) to $25.99/mo (KVM 8) |
| **Real cost** | **$191.52 upfront for 48 months**, renews **$16.99/mo** | 24-month upfront, KVM 1 renews **$11.99/mo** |
| Resources | 2 vCPU / 3 GB (Unlimited), 4 vCPU / 4 GB (Pro) | KVM 1: 1 vCPU / 4 GB · KVM 2: 2 vCPU / 8 GB |
| Bandwidth | "Unlimited", subject to Fair Usage Policy | 4 TB (KVM 1) to 32 TB (KVM 8) |
| Backups | **Daily** | **Weekly only** |
| Root access | not stated | **Full root access** |
| Postgres | **engine not named anywhere** | one-click PostgreSQL |

**Do not buy the managed "Next.js hosting" plan for this app.** Its pages say
"1 Database" without ever naming the engine, never mention PostgreSQL or
pgvector, and do not state root or SSH access. This app needs PostgreSQL with
the pgvector extension and runs Prisma migrations. Confirm the engine with
Hostinger support before considering it; assume MySQL until told otherwise.

The **VPS** is the route that fits: root access is confirmed and PostgreSQL is a
one-click install. Note the headline prices require multi-year upfront payment
and renew at roughly double.

**Sizing:** KVM 1 is 1 vCPU and 4 GB running Next.js *and* Postgres *and*
pgvector HNSW indexes on one box. That is tight — HNSW wants RAM to stay fast.
**KVM 2 (2 vCPU, 8 GB, $8.99/mo) is the realistic floor.**

### The honest cost of this route

1. **You become the sysadmin.** OS patching, Postgres upgrades, TLS renewal,
   process supervision, monitoring, and uptime all become yours. When something
   breaks during exam season at 3am, there is no provider on call.
2. **Weekly backups are not good enough for this app.** It takes payments and
   stores student progress. Losing up to seven days is not acceptable, so you
   would need your own nightly `pg_dump` shipped to R2. That is real work, not a
   checkbox, and it must be tested by restoring it.
3. **You lose** per-branch preview deployments, one-click rollback, automatic
   scaling under a traffic spike, and Vercel's Next-tuned CDN.
4. **Region is fixed after setup.** Hostinger's support page says reinstalling in
   another data centre permanently deletes all data including backups. Choose the
   location correctly the first time.
5. **Hostinger's own pages do not name the VPS city.** They say "India", not
   Mumbai. Confirm the exact option in the dashboard before paying.

### Verdict

**A legitimate option, and arguably the better long-term architecture for an
India-first product** — co-locating the database removes an entire class of
failure and puts the data closer to the students.

**But it is the wrong move this month.** It trades a $0 hosting bill for an
operations job, and launch is the worst time to take that on. The leak is fixed
and there is headroom now. Revisit it after launch with real traffic figures,
when backups can be set up and test-restored without time pressure.

## 5d. The Hostinger Next.js plan does not fix this — checked 21 Dec 2026

**Hostinger's managed Next.js hosting cannot run PostgreSQL.** This is stated on
Hostinger's own support site, not inferred from a review:

> "Since PostgreSQL requires a larger amount of system resources and memory,
> along with specific configurations and permissions that aren't available on
> Web and Cloud hosting plans, VPS Hosting is the supported option."

And again in that article's summary: "MongoDB, Redis, and PostgreSQL all require
VPS Hosting, while MySQL and its related PHP extensions ... are supported across
Web and Cloud hosting plans."

Their guide for connecting a database to a Node.js app on Hostinger is a guide
to connecting **Supabase** — an external provider — and states plainly: "Your
database is hosted on Supabase (third-party provider)."

### Why that matters here

This app runs PostgreSQL 17 with the **pgvector** extension and applies Prisma
migrations. On the managed plan the database would have to stay somewhere else —
Neon, Supabase, Prisma Postgres — reached over the public internet by connection
string.

**So the egress meter keeps running exactly as it does today.** The app would
move from Vercel to Hostinger and the database traffic would still cross a
network that someone bills for. The 5 GB wall stays where it is.

The whole reason a VPS fixes the problem is that the database sits on the *same
machine*. Take that away and you are paying for a change that does not address
the outage at all. It could even be slower, since the app would be in India while
the Neon project is not.

### The India prices, as the pages show them

**Next.js hosting** (`/in/web-apps-hosting/nextjs-hosting`):

| Plan | Shown | Paid today | Renews at |
|---|---|---|---|
| Unlimited | ₹249/mo | **₹11,952 for 48 months** | **₹649/mo** (₹7,788/yr) |
| Pro | ₹599/mo | ₹28,752 for 48 months | ₹1,599/mo |

**VPS** (`/in/vps-hosting`) — every plan is a **24-month upfront** commitment,
with no 12-month or monthly option shown:

| Plan | Shown | Paid today | Renews at | Specs |
|---|---|---|---|---|
| KVM 1 | ₹599/mo | **₹14,376 for 24 months** | ₹999/mo | 1 vCPU, 4 GB, 50 GB, 4 TB |
| KVM 2 | ₹799/mo | **₹19,176 for 24 months** | ₹1,199/mo | 2 vCPU, 8 GB, 100 GB, 8 TB |
| KVM 4 | ₹1,099/mo | ₹26,376 for 24 months | ₹2,399/mo | 4 vCPU, 16 GB, 200 GB, 16 TB |

VPS confirms **full root access** and offers **PostgreSQL as a one-click app**.
India is listed as a region (no city named). Backups are **weekly only**.

### Two pricing traps

1. **The monthly figure is not what you pay.** "₹249/mo" means ₹11,952 handed
   over today for four years. Hostinger states it: "All plans are paid upfront."
2. **Renewal roughly doubles.** The Unlimited plan renews at ₹649/mo — ₹7,788 a
   year, every year after the first term.

A ₹5,500-per-year budget does not match either page as fetched. Check which term
is actually selected at checkout, and read the renewal line before paying.

### What a ₹5,500/year budget actually buys

Nothing on Hostinger that fixes this. The managed plan cannot host the database;
the VPS that can costs ₹14,376–19,176 upfront.

**The option that fits the budget is Prisma Postgres on the free tier: ₹0, with
unlimited data transfer and pgvector included** (see 5b). Keep the app on Vercel,
move the database, and the egress meter disappears without buying a server or
becoming a sysadmin.

## 5e. Full audit — every route measured, 21 December 2026

You asked me to check everything, so I did not read the code and guess. I wrapped
Prisma in an extension that records the serialised byte size of every query
result, walked every page in the app in a browser, and aggregated the log.

### What the audit found beyond the first fix

| Query | Where | Was | Why |
|---|---|---|---|
| `getEnrolledPaths` | dashboard, My paths, resume | **72 KB** | loaded every dot of every enrolled path to count them and find the next one |
| `getPublishedPathsForBrowse` | Explore | **339 KB** | loaded 3,819 dot titles to show counts and run a search |
| `getPublishedPathsMinimal` | dashboard | **227 KB** | loaded every dot of every path to add up hours |
| `getPathBySlug` | path overview, public roadmap, **home page** | **69 KB** | fetched every resource row to call `.length` on it |
| `getPathBySlug` | every dot page | **69 KB** | loaded the whole path to render one dot |
| `dot.groupBy` | admin curriculum | **260 KB** | grouped by `[topicKey, pathId]` with no aggregate — ~3,800 rows |

### What changed

Counting now happens in Postgres. New in `src/server/catalog.ts`:

- `donePerPath` — completed dots per path, one row per path.
- `pathTotals` — hours and dot count per path, one row per path.
- `nextDotPerPath` — `DISTINCT ON` picks the next unfinished dot per path.
- `earnedCertifications` — the student's certifications, straight from Progress.
- `pathIdsMatchingDotTitle` — dot-title search in SQL, and only when something
  was typed.
- `getDotPage` — one dot, its resources, and its two neighbours.
- `getPathOverview` / `pathDotsWithCounts` — dots with resource *counts*.
- `getPublicPath` — resources only for the free dots that display them.
- `getPublicPathPreview` — the home page fetches five dots, not 158.

`topicKeyIndex` in `src/server/curriculum.ts` now aggregates in SQL. I checked
its output against the old implementation for all 21 shared modules: **every dot
count and path count matches exactly.**

### Measured result

| Page | Before | After | Cut |
|---|---|---|---|
| `/dashboard` | 1,659 KB | **14.1 KB** | 99.1% |
| `/explore` | 1,659 KB | **10.0 KB** | 99.4% |
| `/my-paths` | 1,659 KB | **~3 KB** | 99.8% |
| `/resume` | 1,659 KB | **~3 KB** | 99.8% |
| `/` (home) | 69 KB | **~3 KB** | 96% |
| `/learn/[slug]/[order]` | 69 KB | **~3 KB** | 96% |
| `/admin/curriculum` | 260 KB | **49 KB** | 81% |
| `/learn/[slug]`, public roadmap | 69 KB | **51 KB** | 26% |

Dashboard, My paths and the resume builder together now cost **6.8 KB a page
view**, averaged over three loads.

### What is left, and why

- **The roadmap pages are still ~51 KB** on a 158-dot path. That is the page
  listing 158 dots with their titles and descriptions — the bytes are the
  content. At that size the 5 GB allowance covers roughly 98,000 roadmap views a
  month, so it is not worth distorting the page for.
- **`searchPaths` is 42 KB**, but it is `unstable_cache`d for an hour, so it
  costs about 42 KB per hour, not per view.
- **`cleanupImports` reads every imported job row** once a day to filter them in
  JavaScript. The select is narrow and the table is pruned at 30 days, so it is
  bounded — worth revisiting only if job imports grow a lot.
- **`admin-stats` loads active subscriptions with their plan.** Admin-only and it
  grows with paying customers; fine for now, an aggregate later.

### A bug this found that neither `tsc` nor `next build` catches

While trimming the home page I put a shared constant in the preview component
and imported it into the server page. That component is a client component, so
the server received a **client-reference proxy instead of the number**, and
Prisma rejected `take: [object Function]` at runtime. Types passed. The build
passed. The home page returned 500.

It is now in `src/lib/catalog.ts` with a comment explaining why. The lesson is
the same one the `pdf-parse` worker taught during the port: **a green build is
not evidence the page loads.** Every figure in this section came from loading
the page.

### Headroom at today's figures

Taking the dashboard at 14 KB and Neon's 5 GB a month, the catalogue traffic that
caused the outage would now support **roughly 350,000 dashboard views a month**,
against about 3,000 before. You will not meet this ceiling again before you have
revenue to pay for a bigger one.

## 6. Decision and what to do next

**Decided 21 December 2026: staying on Neon.** The leak that caused the outage
is fixed, Neon is what Vercel recommends for this stack, pgvector works, and no
alternative researched here is enough of an improvement to justify a migration
before launch. Prisma Postgres (section 5b) stays the fallback if egress ever
becomes a problem again; the Hostinger plans were ruled out (section 5d).

Revisit only on evidence: a usage alert, or a month's real figures.

### Next steps

1. **Turn on Neon's usage alerts** so the next ceiling is a warning, not an
   outage. This one is yours to do in the Neon console — I cannot reach it.
2. **Watch one month** on the fixed code. The figures above predict dashboard
   and Explore traffic costing roughly a fifth of what it did.
3. ~~**Make `priceFor()` degrade instead of throwing.**~~ Done, 21 Dec 2026.
4. **Revisit when resources are attached to dots**, which is the next thing
   that will grow the payload.
5. **Only then** decide about paying, and decide it from your own usage graph.

## Sources

- [Neon plans](https://neon.com/docs/introduction/plans)
- [Neon changelog, 2 Oct 2026](https://neon.com/docs/changelog/2026-10-02)
- [Supabase egress: what counts, the limit and the fix](https://axonbuild.com/blog/supabase-egress-limit/)
- [Supabase free tier limits 2026](https://greenlightmyapp.com/blog/supabase-pricing)
- [Database pricing comparison 2026–2027](https://agentdeals.dev/database-pricing)
- [PaaS pricing compared: Render, Railway, Fly.io, Hetzner](https://bex.co/blog/2026/09/18/railway-render-flyio-pricing-census-hetzner-flat-rate)
- [Prisma pricing](https://www.prisma.io/pricing) and [free Postgres hosting](https://www.prisma.io/postgres/free-postgresql-hosting)
- [Vercel Postgres is now Neon](https://vercel.com/docs/storage/vercel-postgres/neon-integration) · [Vercel Marketplace storage](https://vercel.com/docs/marketplace-storage)
- [Turso pricing and free-tier limits 2026](https://www.budgetforge.dev/tools/turso-pricing-2026)
- [Cloudflare D1 free-tier limits 2026](https://costbrake.com/guides/cloudflare-d1-pricing)
- [Hostinger Next.js docs](https://docs.hostinger.com/node.js/overview-1/next) · [Next.js hosting plans](https://www.hostinger.com/web-apps-hosting/nextjs-hosting) · [VPS hosting](https://www.hostinger.com/vps-hosting)
- [Hostinger server locations](https://www.hostinger.com/support/1583267-where-are-hostinger-servers-located/)
- [Hostinger: which databases are supported](https://www.hostinger.com/support/1583659-is-postgresql-supported-at-hostinger/) — states PostgreSQL requires VPS
- [Hostinger: connecting a Supabase database to a Node.js app](https://www.hostinger.com/support/connecting-a-supabase-database-to-a-hostinger-node-js-application/)
- India pricing: [Next.js hosting](https://www.hostinger.com/in/web-apps-hosting/nextjs-hosting) · [VPS](https://www.hostinger.com/in/vps-hosting)
