# AI cost control

**Written:** 26 December 2026 · **Tested against the live API:** 27 December 2026
**Goal:** keep the Gemini bill near zero until the app earns revenue, without
making RAG useless.

---

## 1. What was actually wrong

The embedding model in the code, `text-embedding-004`, was **shut down by Google
on 14 January 2026**. Every embedding call would have returned 404 and fallen
through to the offline hash fallback, which matches words rather than meaning.
It logs one warning and otherwise looks like it is working.

So RAG was not expensive. It was not running at all.

Fixed: the default is now `gemini-embedding-001`, which runs until May 2028 and
still accepts the `taskType` the code sends. It returns 3072 dimensions by
default, so `outputDimensionality` stays pinned to 768 to match the
`vector(768)` column, and `embedBatch` already renormalises the truncated
vector, which `gemini-embedding-001` requires and `gemini-embedding-2` does not.

Moving to `gemini-embedding-2` later means dropping `taskType` (it is rejected)
and reindexing. Override `GEMINI_EMBEDDING_MODEL` when you do.

## 2. A model switch no longer returns nonsense

Vectors from two embedding models have the same shape and no shared meaning, so
the cosine distance between them is noise carrying a confident-looking score.
`retrieve()` now searches only documents whose `embeddingModel` matches what
queries are using, and when nothing matches it checks whether the knowledge base
is indexed under some other model and says so in the log.

A switch now degrades to "no results, here is why" instead of "plausible
rubbish". **After any embedding-model change, run `npm run prep:reindex`.**

## 3. Where the tokens go, and what was cut

One mock interview is eight question calls plus one report call. Input dominates.

| Call | Input before | Input now |
|---|---|---|
| Next question × 8 | ~1,800 each | ~1,425 technical · ~925 HR |
| Report × 1 | ~2,700 | unchanged |
| **Per interview** | **~17,100** | **~14,100 technical · ~10,100 HR** |

Two changes, neither of which costs quality:

- **Background is no longer fetched for HR rounds.** A behavioural question asks
  what the candidate did, not what the knowledge base knows, and grounding it in
  technical notes made it worse. Eight retrievals a round saved outright.
- **`topK` 5 → 3 and the context window 3,500 → 2,000 characters.** Three chunks
  is what the prompt could realistically use.

Treat the token figures as estimates from the configured caps, not measurements.

## 4. What it costs

Gemini 3.8 Flash is **$0.75 / $3.75** per million input / output tokens through
31 December 2026, then **$1.50 / $7.50** from 1 January 2027.

At 2027 prices, roughly **₹2–3 per mock interview** and **₹1–2 per CV review**.
Against ₹499/month that is comfortable.

## 5. The real exposure is the ceiling, not the prompt

Per-user hourly limits already exist in `src/server/actions/prep.ts`:

| Action | Per hour |
|---|---|
| Mock interviews | 15 |
| Reports | 10 |
| CV analyses | 12 |
| Practice tests | 30 |

Worst case one abusive account costs about **₹55 an hour**. Fifteen interviews
an hour is generous for a paid feature; consider lowering it before launch.

## 6. Before you deploy

1. **Check your real rate limits** at https://aistudio.google.com/rate-limit.
   Google no longer publishes per-model RPM/RPD, and limits are per *project*,
   not per key. The free tier is reportedly far too low for live traffic.
2. **Move to Tier 1** — billing plus a $5 prepay. It caps spend at $10 per
   rolling 10 minutes, which is a useful safety net in itself.
3. **`prisma migrate deploy`** — pgvector is not yet installed on the production
   database. The migration creates it.
4. **`npm run prep:reindex` with `GEMINI_API_KEY` present.** Indexing without it
   writes hash vectors, and §2 means those then return nothing rather than
   nonsense — visible, but still broken.
5. **Turn on Neon usage alerts** while you are in there.

## 7. What the live API actually showed

Tested with a real key on 27 December 2026. Everything below was found by
running it, not by reading the code.

### The key works and every model we need is reachable

`gemini-3.8-flash`, `gemini-flash-latest`, `gemini-flash-lite-latest`,
`gemini-embedding-001` and `gemini-embedding-2` all resolve. **`text-embedding-004`
does not** — it is gone from the model list, confirming §1 was a live bug and not
a theoretical one.

### The relevance threshold was wrong by a factor of three

`minScore` was 0.18, calibrated for the offline hash whose scores are tiny.
Measured against real embeddings:

| | Top score |
|---|---|
| Six genuinely relevant questions | 0.623 – 0.750 |
| Six about lasagne, cricket, car tyres | 0.423 – 0.483 |

At 0.18 **all six irrelevant queries passed**, so every retrieval spent tokens
on background whether or not it was related, and fed it into the questions. The
threshold is now `MIN_RELEVANCE = 0.55`, mid-band with headroom either side.
Re-measure as the knowledge base grows past interview technique.

### The rubric was silently empty

`dimensionScores` was declared as `obj({})` — an object with no properties.
Gemini fills declared properties only, so it always returned `{}`, which meant
the configurable rubric weights in `rubricWeights` were doing nothing at all.

The schema is now built per round from the dimensions the rubric names. After
the fix a technical round returned
`{technicalAccuracy: 55, problemSolving: 50, depth: 40, clarity: 55}`, and the
weighted mean 0.35×55 + 0.25×50 + 0.2×40 + 0.2×55 = **50.75** matched the stored
overall score exactly.

`recommendedTopics`, `improvementPlan`, `questionBreakdown`, `strengths` and
`weaknesses` were all optional, and the model skipped them. They are required
now. The same was true of all four fields in the CV insights schema, including
`roleFit`, which feeds the "where to learn what you are missing" block.

CV *extraction* is deliberately left optional: a required field there is one the
model would invent rather than leave for the regex fallback.

### A plain reindex now rescues stranded documents

`indexDocument` skipped anything whose text was unchanged, without checking
which model embedded it. Combined with §2 that was a trap: switch model, and the
documents become invisible while `npm run prep:reindex` reports them
"unchanged". It now rebuilds when the stored model differs.

### Quality, measured

A three-question technical round against Zoho produced a genuine follow-up —
the candidate mentioned composite indexes, and the next question asked how
indexes work under the hood. The marking caught that the first answer dodged
the process/thread question entirely and scored it 1/10, then 0/10 on a rerun.
The CV review scored 81/100 mechanically in 3ms and returned quoted strengths,
real bullet rewrites and sensible role fits (75% backend, 65% full stack).

### Latency and congestion

| Call | Time |
|---|---|
| Interview question | 1.4 – 1.7 s |
| Report | 2.5 – 2.9 s |
| CV insights | up to 33 s |

The slow one is congestion, not thinking. During testing **both
`gemini-3.8-flash` and `gemini-flash-latest` returned 503 "high demand"**, and
3.8-flash took 41 seconds to return its error. Only `gemini-flash-lite-latest`
served reliably, and it reports `thoughtsTokenCount: 0` — no thinking tokens, so
no hidden output billing there. Thinking on 3.8-flash could not be measured
because it never answered.

The rotation in `src/lib/ai.ts` handles this correctly: it falls through to a
healthy model and caches the winner for 10 minutes, so only the first call after
a cold start pays the penalty. One smoke check failed mid-congestion and passed
on a rerun — and when grading does fail, the report says "Not scored" rather
than inventing a number, which is the right behaviour.

### Lite now leads, and it costs almost nothing in quality

`MODEL_CANDIDATES` is reordered so `gemini-flash-lite-latest` is tried first.
The stronger models stay in the list behind it: Lite leads, but if Lite is busy
a round still gets marked. Setting `GEMINI_MODEL` would instead pin exactly one
model and remove that fallback, which is why the order was changed in code
rather than by pinning the variable.

The worry was that Lite would mark worse. Measured by re-marking **one fixed
transcript** with each model, so the only variable is the marker:

| Model | Time | Overall | Dimensions | Per-question |
|---|---|---|---|---|
| **gemini-flash-lite-latest** | **2.5 s** | 37.5 | 35 / 45 / 30 / 40 | 9 / 0 / 1 |
| gemini-flash-latest | 15.4 s | **failed — 503** | — | — |
| gemini-3.8-flash | 10.6 s | 35.0 | 35 / 45 / 20 / 40 | 8 / 0 / 1 |

Lite and the flagship agree almost exactly — identical depth, clarity and
technical accuracy, and per-question marks within one point. They diverge only
on problem solving (30 against 20). Lite reached that verdict **four times
faster**, and `gemini-flash-latest` failed outright, correctly reporting the
round as not scored rather than inventing a number.

On this evidence the earlier caution about marking quality was overstated.

## 8. Not done

- **Practice tests and the admin pages have not been re-run since these
  changes.** The interview, report, CV and RAG paths have.
- Reports link no resources locally, because the local database has no
  `Resource` rows at all — all 748 are in Neon. The linkage is untested, not
  broken.
- The `aiCache` layer in `src/server/prep/ai.ts` is built and wired to nothing.
  CV analysis runs once per upload, so caching it would save little; it is worth
  using only if a cacheable, impersonal call appears later.
