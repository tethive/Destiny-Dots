import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";

/**
 * Path completion certificates.
 *
 * A certificate is issued when a student has completed every dot in a path,
 * which is the same condition that drives the progress bar they already watch,
 * so it arrives exactly when the path reads 100%.
 *
 * The path title, the student's name and the dot count are copied onto the row
 * rather than joined at render time. A path gets renamed, re-scoped and grows
 * new dots; a certificate has to keep saying what it said on the day it was
 * earned, or every past certificate silently rewrites itself.
 *
 * Because of that, a path that later gains a dot does NOT invalidate an issued
 * certificate. It only means the student is no longer at 100%, and nothing more.
 */

/** No I, O, 0 or 1 — these get read aloud and typed into the verify page by hand. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode() {
  const bytes = crypto.randomBytes(6);
  const body = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `DD-${new Date().getUTCFullYear()}-${body}`;
}

export type Eligibility =
  | { state: "issued"; code: string; issuedAt: Date; revokedAt: Date | null }
  | { state: "ready"; total: number }
  | { state: "incomplete"; done: number; total: number }
  | { state: "empty" };

/** What the path page should show: an existing certificate, a claim button, or progress. */
export async function certificateStatus(userId: string, pathId: string): Promise<Eligibility> {
  const [existing, total, done] = await Promise.all([
    db.certificate.findUnique({ where: { userId_pathId: { userId, pathId } }, select: { code: true, issuedAt: true, revokedAt: true } }),
    db.dot.count({ where: { pathId } }),
    db.progress.count({ where: { userId, dot: { pathId } } }),
  ]);
  if (existing) return { state: "issued", ...existing };
  // A path with no dots cannot be completed, and issuing for one would make a
  // certificate that attests to nothing.
  if (total === 0) return { state: "empty" };
  if (done >= total) return { state: "ready", total };
  return { state: "incomplete", done, total };
}

export type IssueResult = { ok: true; code: string; created: boolean } | { ok: false; error: string };

/**
 * The certificate PDF is set in Great Vibes and the built-in PDF faces, all of
 * which are Latin-only: a name in Tamil or Devanagari prints as mojibake rather
 * than as missing glyphs, so it is caught here instead of going out garbled.
 * Accented Latin (José, Ramírez) is fine and deliberately allowed.
 */
const LATIN_NAME = /^[\p{Script=Latin}\p{M}\p{Zs}'.\u2019-]+$/u;

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** Trims, collapses runs of spaces, and rejects what the certificate cannot print. */
export function checkRecipientName(raw: string): NameCheck {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { ok: false, error: "Enter the name you want printed on the certificate." };
  if (name.length > 60) return { ok: false, error: "That is too long for the certificate — please keep it under 60 characters." };
  if (!LATIN_NAME.test(name)) {
    return {
      ok: false,
      error: "The certificate can only print Latin letters, so please write your name in English letters. Accents such as é and ñ are fine.",
    };
  }
  if (!/\p{Script=Latin}/u.test(name)) return { ok: false, error: "Enter the name you want printed on the certificate." };
  return { ok: true, name };
}

/**
 * Issues the certificate, or returns the one already issued. Eligibility is
 * recounted here rather than trusting Enrollment.completedAt: that field is
 * written as a side effect of ticking a dot, and a path that gained a dot
 * afterwards would leave it stale and true.
 */
export async function issueCertificate(userId: string, pathId: string, requestedName?: string): Promise<IssueResult> {
  const existing = await db.certificate.findUnique({ where: { userId_pathId: { userId, pathId } }, select: { code: true, revokedAt: true } });
  if (existing) {
    if (existing.revokedAt) return { ok: false, error: "This certificate was withdrawn. Contact support if you think that's wrong." };
    return { ok: true, code: existing.code, created: false };
  }

  const [path, user, total, done] = await Promise.all([
    db.careerPath.findUnique({ where: { id: pathId }, select: { title: true, isPublished: true } }),
    db.user.findUnique({ where: { id: userId }, select: { name: true } }),
    db.dot.count({ where: { pathId } }),
    db.progress.count({ where: { userId, dot: { pathId } } }),
  ]);
  if (!path?.isPublished) return { ok: false, error: "This path isn't available." };
  if (!user) return { ok: false, error: "Account not found." };
  if (total === 0) return { ok: false, error: "This path has no dots yet." };
  if (done < total) return { ok: false, error: `Complete all ${total} dots first — ${total - done} to go.` };

  // The student confirms the spelling when they claim; falling back to the
  // account name keeps older callers and the seed scripts working.
  const named = checkRecipientName(requestedName ?? user.name ?? "");
  if (!named.ok) return { ok: false, error: named.error };

  // Codes are random, so a clash is possible if rare; retry rather than fail.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    try {
      await db.certificate.create({ data: { code, userId, pathId, pathTitle: path.title, recipient: named.name, dotCount: total } });
      return { ok: true, code, created: true };
    } catch {
      // Either the code clashed or the student claimed it in another tab.
      const now = await db.certificate.findUnique({ where: { userId_pathId: { userId, pathId } }, select: { code: true } });
      if (now) return { ok: true, code: now.code, created: false };
    }
  }
  return { ok: false, error: "Couldn't issue the certificate. Please try again." };
}

export type VerifiedCertificate = {
  code: string;
  recipient: string;
  pathTitle: string;
  dotCount: number;
  issuedAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
};

/** Public lookup for the verify page. Returns revoked certificates too, so the page can say so. */
export async function verifyCertificate(code: string): Promise<VerifiedCertificate | null> {
  if (!/^DD-\d{4}-[A-Z0-9]{6}$/.test(code)) return null;
  return db.certificate.findUnique({
    where: { code },
    select: { code: true, recipient: true, pathTitle: true, dotCount: true, issuedAt: true, revokedAt: true, revokeReason: true },
  });
}

/** The certificate a student may download, checked against their own account. */
export async function certificateForUser(code: string, userId: string) {
  const cert = await db.certificate.findUnique({ where: { code } });
  if (!cert || cert.userId !== userId || cert.revokedAt) return null;
  return cert;
}
