/**
 * End-to-end check of the features added on 28 December 2026:
 * certificates, upload budgets, job liveness and official listings.
 *
 * Run: npm run smoke:features
 */
import { db } from "@/lib/db";
import { certificateStatus, checkRecipientName, issueCertificate, verifyCertificate } from "@/server/certificates";
import { getSetting } from "@/server/settings";
import { checkUploadBudget, totalStoredBytes } from "@/server/storage-quota";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  console.log("\n=== Certificates ===");
  const path = await db.careerPath.findFirst({ where: { isPublished: true }, include: { dots: { select: { id: true } } } });
  if (!path || !path.dots.length) {
    console.log("  SKIP  no published path with dots in this database");
  } else {
    const user = await db.user.findFirst({ where: { deletedAt: null }, select: { id: true, name: true } });
    if (!user) {
      console.log("  SKIP  no user in this database");
    } else {
      // Start clean so the run is repeatable.
      await db.certificate.deleteMany({ where: { userId: user.id, pathId: path.id } });
      const before = await db.progress.findMany({ where: { userId: user.id, dot: { pathId: path.id } }, select: { dotId: true } });
      const hadAll = before.length === path.dots.length;

      await db.progress.deleteMany({ where: { userId: user.id, dot: { pathId: path.id } } });
      const incomplete = await certificateStatus(user.id, path.id);
      check("incomplete path is not eligible", incomplete.state === "incomplete", `state=${incomplete.state}`);

      const early = await issueCertificate(user.id, path.id);
      check("issuing early is refused", !early.ok, early.ok ? "it issued one" : early.error);

      await db.progress.createMany({ data: path.dots.map((d) => ({ userId: user.id, dotId: d.id })), skipDuplicates: true });
      const ready = await certificateStatus(user.id, path.id);
      check("finished path is eligible", ready.state === "ready", `state=${ready.state}`);

      const issued = await issueCertificate(user.id, path.id);
      check("certificate issues", issued.ok, issued.ok ? issued.code : issued.error);

      if (issued.ok) {
        check("code matches the public format", /^DD-\d{4}-[A-Z0-9]{6}$/.test(issued.code), issued.code);
        check("code avoids look-alike characters", !/[IO01]/.test(issued.code.slice(8)), issued.code);

        const again = await issueCertificate(user.id, path.id);
        check("claiming twice returns the same code", again.ok && again.code === issued.code && !again.created);

        const found = await verifyCertificate(issued.code);
        check("verify finds it", Boolean(found), found ? `${found.recipient} · ${found.pathTitle}` : "not found");
        check("verify rejects a made-up code", (await verifyCertificate("DD-2026-ZZZZZZ")) === null);
        check("verify rejects a malformed code", (await verifyCertificate("not-a-code")) === null);

        const row = await db.certificate.findUniqueOrThrow({ where: { code: issued.code } });
        check("dot count is snapshotted", row.dotCount === path.dots.length, `${row.dotCount} of ${path.dots.length}`);
        check("path title is snapshotted", row.pathTitle === path.title, row.pathTitle);

        // The PDF itself is checked over HTTP: @react-pdf cannot be loaded
        // under tsx (ERR_PACKAGE_PATH_NOT_EXPORTED on @react-pdf/hyphenate),
        // which is why the invoice PDFs are tested the same way.

        // Revoked certificates still verify, but as withdrawn.
        await db.certificate.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokeReason: "smoke test" } });
        const revoked = await verifyCertificate(row.code);
        check("withdrawn certificate still resolves", Boolean(revoked?.revokedAt), revoked?.revokeReason ?? "");
        await db.certificate.delete({ where: { id: row.id } });
      }

      // Put the database back the way it was found.
      await db.progress.deleteMany({ where: { userId: user.id, dot: { pathId: path.id } } });
      if (before.length) await db.progress.createMany({ data: before.map((p) => ({ userId: user.id, dotId: p.dotId })), skipDuplicates: true });
      check("progress restored", (await db.progress.count({ where: { userId: user.id, dot: { pathId: path.id } } })) === before.length, hadAll ? "was complete" : `${before.length} dots`);
    }
  }

  console.log("\n=== Printed names ===");
  {
    const ok = (raw: string) => checkRecipientName(raw);
    const tidy = ok("  Adhi   Gautham  ");
    check("spaces are tidied", tidy.ok && tidy.name === "Adhi Gautham", tidy.ok ? `"${tidy.name}"` : tidy.error);

    const accented = ok("José Ramírez-O'Brien");
    check("accented Latin is accepted", accented.ok, accented.ok ? accented.name : accented.error);

    const tamil = ok("ஆதித்யா ராகுநாதன்");
    check("a Tamil name is refused, not printed as mojibake", !tamil.ok, tamil.ok ? "it was accepted" : "");

    const devanagari = ok("आदित्य");
    check("a Devanagari name is refused", !devanagari.ok);

    check("an empty name is refused", !ok("   ").ok);
    check("a 70-character name is refused", !ok("A".repeat(70)).ok);
    check("punctuation alone is refused", !ok("'.'").ok);

    // The whole point of the field: the printed name need not be the login name.
    const chosen = await db.careerPath.findFirst({ where: { isPublished: true }, include: { dots: { select: { id: true } } } });
    const subject = await db.user.findFirst({ where: { deletedAt: null }, select: { id: true } });
    if (!chosen || !chosen.dots.length || !subject) {
      console.log("  SKIP  no path or user for the end-to-end name check");
    } else {
      await db.certificate.deleteMany({ where: { userId: subject.id, pathId: chosen.id } });
      const had = await db.progress.count({ where: { userId: subject.id, dot: { pathId: chosen.id } } });
      await db.progress.createMany({ data: chosen.dots.map((d) => ({ userId: subject.id, dotId: d.id })), skipDuplicates: true });

      const refused = await issueCertificate(subject.id, chosen.id, "ஆதித்யா");
      check("issuing refuses a name the PDF cannot print", !refused.ok);

      const issued = await issueCertificate(subject.id, chosen.id, "  Adhi   Gautham ");
      check("issuing stores the chosen name", issued.ok);
      if (issued.ok) {
        const row = await db.certificate.findUnique({ where: { code: issued.code }, select: { recipient: true } });
        check("the stored name is the tidied one", row?.recipient === "Adhi Gautham", row?.recipient ?? "missing");
      }

      await db.certificate.deleteMany({ where: { userId: subject.id, pathId: chosen.id } });
      if (had === 0) await db.progress.deleteMany({ where: { userId: subject.id, dot: { pathId: chosen.id } } });
      console.log("  cleaned up the name-check certificate");
    }
  }

  console.log("\n=== Upload budgets ===");
  const m = await getSetting("marketplace");
  const MB = 1024 * 1024;
  console.log(`  caps: ${m.maxSourceMb} MB zip · ${m.maxImageMb} MB image · ${m.maxProjectMb} MB per project`);

  const tooBig = await checkUploadBudget({ purpose: "project-source", size: (m.maxSourceMb + 1) * MB });
  check("oversized ZIP is refused", "error" in tooBig, "error" in tooBig ? tooBig.error.slice(0, 60) : "");
  const okZip = await checkUploadBudget({ purpose: "project-source", size: 1 * MB });
  check("a 1 MB ZIP is allowed", "ok" in okZip);
  const bigImage = await checkUploadBudget({ purpose: "project-image", size: (m.maxImageMb + 1) * MB });
  check("oversized image is refused", "error" in bigImage);
  const resume = await checkUploadBudget({ purpose: "resume", size: 1 * MB });
  check("CV uploads skip the marketplace caps", "ok" in resume);

  const project = await db.project.findFirst({ select: { id: true } });
  if (!project) {
    console.log("  SKIP  no project in this database for the per-project cap");
  } else {
    const over = await checkUploadBudget({ purpose: "project-source", size: m.maxSourceMb * MB, projectId: project.id, kind: "SOURCE" });
    check("per-project cap is evaluated", "ok" in over || "error" in over);
  }
  console.log(`  stored across the account: ${(await totalStoredBytes(true) / MB).toFixed(2)} MB`);

  console.log("\n=== Job liveness ===");
  const jobCols = await db.$queryRaw<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns WHERE table_name = 'JobListing' AND column_name IN ('lastCheckedAt', 'deadSince', 'deadReason')`;
  check("job health columns exist", jobCols.length === 3, jobCols.map((c) => c.column_name).join(", "));

  console.log("\n=== Official listings ===");
  const officialCol = await db.$queryRaw<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns WHERE table_name = 'Project' AND column_name = 'isOfficial'`;
  check("Project.isOfficial exists", officialCol.length === 1);

  console.log(`\n${passed} passed, ${failed} failed.\n`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
