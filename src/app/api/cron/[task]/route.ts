import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { cleanupImports, importJobs, importUpdates } from "@/server/importers";
import { checkJobListings, purgeDeadJobs } from "@/server/job-health";
import { checkLinks } from "@/server/link-check";
import { pruneCache } from "@/server/prep/ai";
import { expireStaleInterviews } from "@/server/prep/interviews";
import { expireStaleAttempts } from "@/server/prep/tests";
import { sendUsageAlertIfNeeded, trackUsage } from "@/server/usage";

export const maxDuration = 300;

/** Vercel Cron calls these with "Authorization: Bearer <CRON_SECRET>". */
function authorized(request: Request) {
  const secret = env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

const tasks = {
  "import-jobs": async () => ({ reports: await importJobs() }),
  "import-updates": async () => ({ reports: await importUpdates() }),
  maintenance: async () => {
    const [cleanup, links, jobs, abandoned, expiredTests, expiredInterviews, prunedAiCache, usage] = await Promise.all([
      cleanupImports(),
      checkLinks(undefined, 60),
      // Hide listings whose URL has gone, then delete the ones that have been
      // hidden long enough that nobody is waiting on them.
      checkJobListings(40).then(async (checked) => ({ ...checked, purged: await purgeDeadJobs() })),
      // Checkouts that were opened but never paid.
      db.order.updateMany({ where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 2 * 86_400_000) } }, data: { status: "FAILED" } }),
      // Tests and interviews whose timer ran out while the tab was closed, so
      // they show a real result instead of sitting open.
      expireStaleAttempts(),
      expireStaleInterviews(),
      pruneCache(),
      sendUsageAlertIfNeeded(),
    ]);
    return { cleanup, links, jobs, abandonedOrders: abandoned.count, expiredTests, expiredInterviews, prunedAiCache, usage };
  },
} as const;

export async function GET(request: Request, ctx: RouteContext<"/api/cron/[task]">) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { task } = await ctx.params;
  const run = tasks[task as keyof typeof tasks];
  if (!run) return NextResponse.json({ error: "Unknown task" }, { status: 404 });
  await trackUsage("vercel", "cron_runs");
  const started = Date.now();
  const result = await run();
  console.info(`[cron] ${task} finished in ${Date.now() - started}ms`, JSON.stringify(result));
  return NextResponse.json({ ok: true, task, ms: Date.now() - started, ...result });
}
