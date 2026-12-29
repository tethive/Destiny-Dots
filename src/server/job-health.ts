import "server-only";
import { db } from "@/lib/db";
import { safeFetch } from "@/lib/security";

/**
 * Keeps dead job listings off the board.
 *
 * A student clicking through to a 404 is worse than seeing no job at all, and
 * imported listings go stale fast — most boards delist a role within weeks of
 * it being filled. The nightly maintenance run checks the least recently
 * checked listings, hides anything that has clearly gone, and deletes it a
 * month later once nobody is relying on it.
 *
 * Deciding "gone" is deliberately narrow. Only 404 and 410 count: job boards
 * routinely answer a bot with 403, 429 or a redirect to a login wall, and
 * treating those as dead would quietly empty the board. A request that fails to
 * connect proves nothing either, so it leaves the listing alone.
 */

/** Days a listing stays hidden before it is deleted. */
export const PURGE_AFTER_DAYS = 30;

export type DeadReason = "expired" | "gone" | "delisted";

type Probe = { dead: false } | { dead: true; reason: DeadReason } | { inconclusive: true };

async function probe(url: string): Promise<Probe> {
  // HEAD first — it is cheap and most boards answer it. Some reject HEAD with
  // 405, so those fall through to a GET before anything is concluded.
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const res = await safeFetch(url, { method, timeoutMs: 8000 });
      await res.body?.cancel().catch(() => null);
      if (res.status === 404 || res.status === 410) return { dead: true, reason: "gone" };
      if (res.status === 405 && method === "HEAD") continue;
      return { dead: false };
    } catch {
      if (method === "GET") return { inconclusive: true };
    }
  }
  return { inconclusive: true };
}

/**
 * Checks the least recently checked published listings and hides the dead ones.
 * Runs in small batches so one slow host can't stall the whole job.
 */
export async function checkJobListings(limit = 40) {
  const now = new Date();
  const jobs = await db.jobListing.findMany({
    where: { isPublished: true, NOT: { url: "" } },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }],
    take: limit,
    select: { id: true, url: true, expiresAt: true },
  });

  let hidden = 0;
  let alive = 0;
  let unknown = 0;

  for (let i = 0; i < jobs.length; i += 8) {
    const batch = jobs.slice(i, i + 8);
    const results = await Promise.all(
      batch.map(async (job) => {
        if (job.expiresAt && job.expiresAt < now) return { job, verdict: { dead: true, reason: "expired" } as const };
        return { job, verdict: await probe(job.url) };
      }),
    );
    for (const { job, verdict } of results) {
      if ("inconclusive" in verdict) {
        unknown++;
        // Still record the attempt, or an unreachable host would be retried
        // ahead of everything else on every single run.
        await db.jobListing.update({ where: { id: job.id }, data: { lastCheckedAt: now } });
        continue;
      }
      if (verdict.dead) {
        hidden++;
        await db.jobListing.update({
          where: { id: job.id },
          data: { isPublished: false, deadSince: now, deadReason: verdict.reason, lastCheckedAt: now },
        });
      } else {
        alive++;
        await db.jobListing.update({ where: { id: job.id }, data: { lastCheckedAt: now, deadSince: null, deadReason: null } });
      }
    }
  }

  return { checked: jobs.length, hidden, alive, unknown };
}

/*
 * There is deliberately no "dropped from the feed" check.
 *
 * The importer asks Adzuna for results_per_page=15 and max_days_old=14, so a
 * role that is still open but was posted three weeks ago is simply absent from
 * the feed. Treating absence as a delist would hide most of the board every
 * night. Imported listings already carry expiresAt = postedAt + 30 days, which
 * covers the same ground without guessing.
 */

/**
 * Deletes listings that have been hidden for a month.
 *
 * Two are spared. A listing a student saved stays, because SavedJob cascades on
 * delete and their saved list would lose a row with no explanation; it is
 * already hidden, so nobody new will find it. A hand-written listing stays too
 * — an admin typed it in on purpose, and deleting their work on a timer is not
 * the machine's call. Both are visible in Admin → Job listings.
 */
export async function purgeDeadJobs() {
  const cutoff = new Date(Date.now() - PURGE_AFTER_DAYS * 86_400_000);
  const res = await db.jobListing.deleteMany({
    where: { deadSince: { lt: cutoff }, source: { not: "manual" }, saves: { none: {} } },
  });
  return res.count;
}
