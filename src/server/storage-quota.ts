import "server-only";
import { db } from "@/lib/db";
import type { UploadPurpose } from "@/lib/storage";
import { getSetting } from "@/server/settings";

/**
 * Upload budgets. Object storage is the only resource a seller can exhaust on
 * the platform's behalf, and R2's free tier is a hard 10 GB, so every upload is
 * checked three ways before the browser is handed a presigned URL:
 *
 *   per file     — Admin → Marketplace (maxSourceMb / maxImageMb)
 *   per project  — maxProjectMb, counting every file already attached
 *   account-wide — the R2 limit in Admin → Usage, with headroom kept back
 *
 * Checking before the presign matters: once the browser has a URL the bytes are
 * already billable, and refusing afterwards means paying to store and delete.
 */

const MB = 1024 * 1024;
const GB = 1024 ** 3;

/** Stop short of the plan limit so the last uploads before the wall still work. */
const GLOBAL_HEADROOM = 0.95;

/** Total bytes is two aggregates; uploads are bursty, so one read serves a minute of them. */
let totalCache: { bytes: number; at: number } | null = null;
const TOTAL_CACHE_MS = 60_000;

export async function totalStoredBytes(force = false) {
  if (!force && totalCache && Date.now() - totalCache.at < TOTAL_CACHE_MS) return totalCache.bytes;
  const [resources, projectFiles] = await Promise.all([
    db.resource.aggregate({ where: { fileKey: { not: null } }, _sum: { fileSize: true } }),
    db.projectFile.aggregate({ _sum: { size: true } }),
  ]);
  const bytes = (resources._sum.fileSize ?? 0) + (projectFiles._sum.size ?? 0);
  totalCache = { bytes, at: Date.now() };
  return bytes;
}

/** Call after any upload or delete so the next check isn't working from a stale total. */
export function forgetStorageTotal() {
  totalCache = null;
}

export async function projectStoredBytes(projectId: string, excludeKinds?: ("COVER" | "SCREENSHOT" | "SOURCE")[]) {
  const agg = await db.projectFile.aggregate({
    where: { projectId, ...(excludeKinds?.length ? { NOT: { kind: { in: excludeKinds } } } : {}) },
    _sum: { size: true },
  });
  return agg._sum.size ?? 0;
}

const mb = (bytes: number) => (bytes >= MB ? `${Math.round(bytes / MB)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export type BudgetCheck = { error: string } | { ok: true };

/**
 * Whether `size` more bytes may be stored for this purpose.
 *
 * A COVER or SOURCE file replaces the one already there (attachProjectFile
 * deletes the old one), so its bytes are discounted from the project's total —
 * otherwise re-uploading a cover would slowly use up the project's budget.
 */
export async function checkUploadBudget(input: { purpose: UploadPurpose; size: number; projectId?: string; kind?: "COVER" | "SCREENSHOT" | "SOURCE" }): Promise<BudgetCheck> {
  const { purpose, size, projectId, kind } = input;

  if (purpose === "project-source" || purpose === "project-image") {
    const settings = await getSetting("marketplace");
    const perFile = (purpose === "project-source" ? settings.maxSourceMb : settings.maxImageMb) * MB;
    if (size > perFile) {
      return {
        error:
          purpose === "project-source"
            ? `Source archives must be under ${settings.maxSourceMb} MB. Remove node_modules, virtual environments and build output before zipping — buyers rebuild those anyway.`
            : `Images must be under ${settings.maxImageMb} MB. Export as WebP or JPEG at around 1600px wide.`,
      };
    }

    if (projectId) {
      // A replacement does not add to the total, so don't count what it replaces.
      const replaced = kind && kind !== "SCREENSHOT" ? [kind] : undefined;
      const used = await projectStoredBytes(projectId, replaced);
      const budget = settings.maxProjectMb * MB;
      if (used + size > budget) {
        return { error: `This project would use ${mb(used + size)} of its ${settings.maxProjectMb} MB. Remove a screenshot or shrink the archive — ${mb(Math.max(0, budget - used))} is left.` };
      }
    }
  }

  const { r2StorageGb } = await getSetting("usage");
  const ceiling = r2StorageGb * GB * GLOBAL_HEADROOM;
  const stored = await totalStoredBytes();
  if (stored + size > ceiling) {
    return { error: "File storage is full. The team has been alerted — please try again later, or contact support." };
  }

  return { ok: true };
}
