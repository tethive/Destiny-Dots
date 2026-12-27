# Resources — copyright, embedding and the rules that actually bind us

**Written:** 22 December 2026 · **Audited:** the mechanism in code *and* the
live Neon catalogue — 748 resources, see §2.

I am not a lawyer and this is not legal advice. It is an engineering audit of
what the application does and what the published terms of the services we rely
on say about it, with the sources quoted so you can check them.

---

## 1. The short answer

**Your instinct is right about copyright, and that is not where the risk is.**

Linking to a website is not copying it. No reproduction is made, nothing is
stored, and the visitor's browser fetches the page from the owner's own server.
Embedding a YouTube video through YouTube's own player is likewise not
reproduction: the bytes come from YouTube, under the licence the uploader gave
YouTube. YouTube's own terms say so plainly:

> You may also show YouTube videos through the embeddable YouTube player.

So: **no copyright problem from linking, and none from embedding.**

The exposure is somewhere else entirely — **contract**. YouTube's API Services
Developer Policies govern the embedded player, and one clause cuts directly
across a paid product:

> **F.3 Playback Integrity.** …must not charge users to watch content in an
> embedded YouTube player.
>
> …must not otherwise gate access to a video by requiring a user to take an
> action other than clicking the play button.

The consequence of breaching that is not a copyright claim. It is YouTube
disabling your embeds or cutting off access. For a curriculum that leans on
YouTube, that is an operational risk rather than a legal one — and it would
arrive without warning.

---

## 2. The actual catalogue — audited 22 December 2026

Run against production (`ap-southeast-1`), read-only:

```bash
npm run audit:resources:neon
```

**748 resources across 154 hosts.**

| Finding | Count | Verdict |
|---|---|---|
| Files we host ourselves | **0** | **Nothing to answer for.** No reproduction anywhere |
| Non-commercial licences | **0** | No `roadmap.sh`, nothing NC |
| **Video behind the paywall** | **136** | **The one real problem** |
| Third-party pages framed in the app | 189 | Worth a look, not urgent |
| Broken links | 3 | Students are paying to reach these |

The first two lines are the important ones. **You copy nothing and host
nothing.** Every resource is a link or an official embed, which is exactly
what you believed, and it means the copyright question really is settled.

The link checker has run across the whole catalogue — 745 OK, 3 broken, none
unchecked — so the 457 resources marked embeddable were each confirmed to
permit framing by their own headers.

### The 136

Of 268 YouTube resources, 136 sit in paid dots: freeCodeCamp, Fireship, Alex
The Analyst, Web Dev Simplified, Google's own Chrome Developers channel. All
free to watch on YouTube; all currently requiring payment here.

### What freeing them would cost you — nothing

| | |
|---|---|
| Dots in total | 3,819 |
| Paid dots | 3,603 |
| Paid dots containing a video | 2,415 |
| **…that keep other resources if the video is freed** | **2,415** |
| **…that would be left with nothing** | **0** |

Those dots average 3.0 resources, of which **1.9 are not video**. Every single
paid dot with a video also carries documentation, a hands-on exercise, or
both — plus the sequencing, the checkpoint quiz and progress tracking, none of
which is YouTube's.

So the compliant design costs you no saleable content at all.

---

## 3. What the application actually does

Verified by reading `src/lib/embed.ts`, `src/server/link-check.ts` and the dot
page. Most of this is already right.

| Source | How it is shown | Verdict |
|---|---|---|
| YouTube | Official `youtube-nocookie.com/embed/` player | **Correct.** Privacy-enhanced, no cookies until play |
| Vimeo | Official `player.vimeo.com` with `dnt=1` | **Correct** |
| Loom | Official `loom.com/embed` | **Correct** |
| Google Docs, Slides, Drive | Official `/preview` and `/embed` | **Correct**, if the doc's own sharing allows it |
| Any other page | Framed **only** when the site's own `X-Frame-Options` and CSP `frame-ancestors` permit it; otherwise opens in a new tab | **Good practice** — see the caveat below |
| Uploaded files | Served from our own storage | **Highest risk** — this is copying |

Two things worth knowing about the player parameters we pass:

- `modestbranding=1` has done nothing since **15 August 2023**. Google's own
  parameter reference says: *"This parameter is deprecated and has no effect."*
  Harmless, but it is dead code and should not be relied on to reduce branding.
- `rel=0` no longer hides related videos. Since September 2018 it only limits
  them to the same channel as the video just played. You cannot turn related
  videos off.

Neither is a violation. Both matter if you assumed the player was more
"ours" than it is — it is not, and the policies forbid making it so.

---

## 4. The one real problem

**A YouTube video behind the paywall.**

The dot page is careful: a locked resource's URL and file key are never sent to
the browser. That is good security. But it is precisely the shape the policy
forbids — the video becomes watchable **because the student paid**. Whether the
gate is `Resource.isPremium` or a paid dot, the effect is the same.

This is structurally possible in the app today. Whether it is actually
happening depends on your Neon data, which the script will tell you.

### What to do about it

The cleanest fix keeps your business model intact, because **you are not
selling the videos**. You are selling the roadmap, the sequencing, the
curation, the quizzes, the ATS review, the mock interviews and the progress
tracking. The video is someone else's free work that you are pointing at.

| Option | What it means | My view |
|---|---|---|
| **Never gate a video resource** | A YouTube video inside a paid dot stays watchable; everything else in that dot is still gated | **Recommended.** Compliant, and costs you nothing you were really charging for |
| Keep videos in free dots only | Simple, but weakens paid dots | Workable |
| Self-host or licence video | Full control, real cost | Only if video becomes core |
| Leave it | Embeds may be cut off without notice | Not worth it |

The numbers in §2 settle it: not one paid dot would be emptied. I have not
implemented the change, because it alters what students get for their money
and that is your call — but there is no commercial reason not to.

---

## 5. The other categories

| Category | Risk | Why |
|---|---|---|
| **Plain links to websites** | **None** | Not copying. This is how the web works |
| **YouTube/Vimeo/Loom embeds, ungated** | **None** | Expressly permitted by their terms |
| **Google Docs embeds** | **Low** | Fine if the owner shared it publicly; we only render what their sharing allows |
| **Framing an ordinary website** | **Medium** | No `X-Frame-Options` is not the same as permission. Some sites' terms forbid framing, and a commercial product framing their page can look like passing off. Respecting the header is the right default — but if a site objects, honour it |
| **`roadmap.sh`** | **Medium** | **CC BY-NC-SA 4.0 — non-commercial.** Linking is fine. Copying its content, structure or diagrams into a paid product is not. Already flagged in the IP audit |
| **Files we host** | **Highest** | A PDF or slide deck in our storage is a reproduction. Each one must be our own work, public domain, or licensed in writing |
| **Titles, descriptions, durations we write** | **None** | Ours |

---

## 6. What I would do, in order

1. **Run the script against Neon.** Until then, everything above is structural.
2. **Decide the video-gating rule** and let me enforce it in code.
3. **Check every uploaded file** has a written basis. This is the only category
   where a copyright claim is actually plausible.
4. **Keep `roadmap.sh` as links only.** Never copy its content.
5. **Record provenance when adding a resource.** A `licence` and `addedBy`
   field would turn this from an audit into something continuously true. Small
   change, large payoff once the catalogue grows.
6. **Attribute visibly.** Not legally required for linking, but showing the
   source host and creator under each resource is both honest and good for
   students — and it is the opposite of the behaviour the policies forbid.

---

## Sources

- YouTube API Services — Developer Policies, §F.2 Branding, §F.3 Playback
  Integrity, §G.1 Prohibited Actions, §I Additional Prohibitions:
  <https://developers.google.com/youtube/terms/developer-policies>
- YouTube Terms of Service: <https://www.youtube.com/static?template=terms>
- YouTube IFrame player parameters (`modestbranding` deprecation 15 Aug 2023;
  `rel` change effective 25 Sep 2018):
  <https://developers.google.com/youtube/player_parameters>
- roadmap.sh licence (CC BY-NC-SA 4.0), recorded in
  `docs/INTERVIEW_MODULE_IP_AUDIT.md`
