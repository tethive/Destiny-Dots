/**
 * Checks every resource in the database against the rules that actually bind us.
 *
 * Run it against whichever database you want to check:
 *   DATABASE_URL="<your Neon URL>" npm run audit:resources
 *
 * It only reads. It changes nothing.
 *
 * The rule that matters most is not copyright. Linking is not copying, and
 * YouTube's own terms allow the embeddable player. The binding constraint is
 * YouTube's API Services Developer Policies, section F.3 "Playback Integrity":
 * an API client "must not charge users to watch content in an embedded YouTube
 * player", and "must not otherwise gate access to a video by requiring a user
 * to take an action other than clicking the play button".
 *
 * A YouTube video sitting behind our paywall breaks the first of those.
 */
import { db } from "@/lib/db";
import { presentResource } from "@/lib/embed";

const VIDEO_HOSTS = /(^|\.)youtube\.com$|^youtu\.be$|^vimeo\.com$|^loom\.com$/;

/** Sources whose licence forbids commercial reuse — safe to link, not to copy. */
const NON_COMMERCIAL = [
  { host: "roadmap.sh", licence: "CC BY-NC-SA 4.0" },
];

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** The host we are pointed at, with the credentials stripped out. */
function targetHost() {
  try {
    const u = new URL(process.env.DATABASE_URL ?? "");
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "(DATABASE_URL not set or unparseable)";
  }
}

async function main() {
  console.log(`Database: ${targetHost()}\n`);
  const resources = await db.resource.findMany({
    select: {
      id: true, title: true, url: true, type: true, isPremium: true,
      fileKey: true, fileName: true, embeddable: true, linkStatus: true,
      dots: { select: { dot: { select: { isFree: true, title: true, path: { select: { slug: true } } } } } },
    },
  });

  console.log(`Checked ${resources.length} resources.\n`);
  if (resources.length === 0) {
    console.log("Nothing in this database. Point DATABASE_URL at the one you mean.");
    await db.$disconnect();
    return;
  }

  const paywalledVideo: string[] = [];
  const uploadedFiles: string[] = [];
  const nonCommercial: string[] = [];
  const framedPages: string[] = [];
  const broken: string[] = [];
  const hosts = new Map<string, number>();

  for (const r of resources) {
    const host = hostOf(r.url);
    if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1);

    const shown = presentResource({ url: r.url, fileKey: r.fileKey, fileMime: null, embeddable: r.embeddable });
    const isVideoEmbed = shown.kind === "video-embed" || (host !== null && VIDEO_HOSTS.test(host));

    // Behind the paywall if the resource itself is premium, or every dot
    // carrying it is paid. A resource in at least one free dot is reachable.
    const inAFreeDot = r.dots.some((d) => d.dot.isFree);
    const behindPaywall = r.isPremium || (r.dots.length > 0 && !inAFreeDot);

    if (isVideoEmbed && behindPaywall) {
      const why = r.isPremium ? "marked premium" : "only in paid dots";
      paywalledVideo.push(`  ${r.title}\n      ${r.url}\n      ${why}`);
    }
    if (r.fileKey) uploadedFiles.push(`  ${r.fileName ?? r.fileKey} — "${r.title}"`);
    const nc = NON_COMMERCIAL.find((n) => host === n.host || host?.endsWith(`.${n.host}`));
    if (nc) nonCommercial.push(`  ${r.title} — ${host} (${nc.licence})${r.fileKey ? "  ** COPIED, not linked **" : ""}`);
    if (shown.kind === "page" || (shown.kind === "doc-embed" && !/google\.com$/.test(host ?? ""))) {
      framedPages.push(`  ${host} — "${r.title}"`);
    }
    if (r.linkStatus === "BROKEN") broken.push(`  ${r.title} — ${r.url}`);
  }

  const section = (title: string, lines: string[], note: string) => {
    console.log(`${title}: ${lines.length}`);
    if (lines.length) {
      console.log(`  ${note}`);
      console.log(lines.slice(0, 40).join("\n"));
      if (lines.length > 40) console.log(`  …and ${lines.length - 40} more`);
    }
    console.log("");
  };

  section(
    "VIDEO BEHIND THE PAYWALL",
    paywalledVideo,
    "Breaks YouTube Developer Policies F.3.1. Make these free, or replace them.",
  );
  section(
    "FILES WE HOST OURSELVES",
    uploadedFiles,
    "Copies, not links. Each needs to be our own work or properly licensed.",
  );
  section(
    "NON-COMMERCIAL LICENCES",
    nonCommercial,
    "Fine to link. Not fine to copy or host.",
  );
  section(
    "THIRD-PARTY PAGES FRAMED IN THE APP",
    framedPages,
    "No X-Frame-Options is not the same as permission. Check their terms.",
  );
  section("BROKEN LINKS", broken, "Dead resources a student has paid to reach.");

  console.log(`DISTINCT HOSTS: ${hosts.size}`);
  for (const [h, n] of [...hosts].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
    console.log(`  ${h.padEnd(36)} ${n}`);
  }

  const problems = paywalledVideo.length + nonCommercial.length;
  console.log(`\n${problems === 0 ? "No blocking problems found." : `${problems} item(s) need a decision.`}`);
  await db.$disconnect();
}

void main();
