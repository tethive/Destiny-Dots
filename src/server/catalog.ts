import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import type { Level as DbLevel } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isDomainLive, liveDomains, type CareerPath, type Level, type PathSummary, type ResourceType } from "@/lib/catalog";

/** Cleared whenever an admin publishes or edits catalogue content. */
export const CATALOGUE_TAG = "catalogue";

const levelLabel: Record<DbLevel, Level> = { BEGINNER: "Beginner", INTERMEDIATE: "Intermediate", ADVANCED: "Advanced" };

export const pathInclude = {
  dots: {
    orderBy: { order: "asc" },
    include: {
      resources: { orderBy: { order: "asc" }, include: { resource: true } },
      _count: { select: { questions: true } },
    },
  },
} satisfies Prisma.CareerPathInclude;

export type PathWithDots = Prisma.CareerPathGetPayload<{ include: typeof pathInclude }>;

/**
 * The catalogue without its resources.
 *
 * `pathInclude` pulls every dot-resource join and every full resource row. The
 * dashboard, My paths, Explore and the resume builder need none of that — they
 * count dots and read titles — and at 34 paths and ~3,800 dots the difference
 * was over a megabyte of database egress on every one of those page views.
 * Only the path detail pages, which actually render resources, use the full
 * include now.
 */
export const pathDotsLite = {
  dots: {
    orderBy: { order: "asc" },
    select: {
      id: true, pathId: true, order: true, title: true,
      isFree: true, hours: true, description: true, certification: true,
    },
  },
} satisfies Prisma.CareerPathInclude;

export type PathWithLiteDots = Prisma.CareerPathGetPayload<{ include: typeof pathDotsLite }>;

/**
 * Thinner still, for the recommendation pass.
 *
 * That one scores every published path, so it is the call where per-dot bytes
 * multiply fastest — and all it reads from a dot is `hours`.
 */
export const pathDotsMinimal = {
  dots: { orderBy: { order: "asc" }, select: { id: true, hours: true } },
} satisfies Prisma.CareerPathInclude;

export type PathWithMinimalDots = Prisma.CareerPathGetPayload<{ include: typeof pathDotsMinimal }>;

/**
 * A path's dots with resource and question *counts* rather than the rows.
 *
 * The path overview lists every dot and shows "N resources" next to each. It
 * was reading `d.resources.length` off the full include, which fetched every
 * dot-resource join row and every resource body to produce a number — 52 KB a
 * view. Postgres counts them instead.
 */
export const pathDotsWithCounts = {
  dots: {
    orderBy: { order: "asc" },
    select: {
      id: true, pathId: true, order: true, title: true, description: true,
      hours: true, isFree: true, certification: true,
      _count: { select: { resources: true, questions: true } },
    },
  },
} satisfies Prisma.CareerPathInclude;

export type PathWithDotCounts = Prisma.CareerPathGetPayload<{ include: typeof pathDotsWithCounts }>;

/**
 * The public shape of a path, fetched without loading resources it will not show.
 *
 * `toPublicPath` lists every resource only for the *free* dots — the rest get a
 * count. Reading that off the full include fetched every resource body in the
 * path to render a number, 69 KB on the public roadmap page, which is the page
 * anonymous visitors and crawlers hit most. Now the counts come from Postgres
 * and only the free dots' resources are fetched.
 */
export const getPublicPath = cache(async (slug: string): Promise<(CareerPath & { id: string }) | null> => {
  const p = await db.careerPath.findUnique({ where: { slug }, include: pathDotsWithCounts });
  if (!p) return null;

  const freeRows = await db.dotResource.findMany({
    where: { dot: { pathId: p.id, isFree: true } },
    orderBy: { order: "asc" },
    select: {
      dotId: true,
      resource: { select: { title: true, type: true, duration: true, isPremium: true } },
    },
  });
  const freeByDot = new Map<string, CareerPath["dots"][number]["resources"]>();
  for (const row of freeRows) {
    const list = freeByDot.get(row.dotId) ?? [];
    list.push({
      title: row.resource.title,
      type: row.resource.type.toLowerCase() as ResourceType,
      duration: row.resource.duration ?? "",
      isPremium: row.resource.isPremium,
    });
    freeByDot.set(row.dotId, list);
  }

  return {
    id: p.id,
    slug: p.slug,
    domainTag: p.domainTag as CareerPath["domainTag"],
    title: p.title,
    summary: p.summary,
    level: levelLabel[p.level],
    duration: p.duration,
    roles: p.roles,
    outcomes: p.outcomes,
    isPublished: p.isPublished,
    dots: p.dots.map((d) => ({
      order: d.order,
      title: d.title,
      description: d.description,
      hours: d.hours,
      isFree: d.isFree,
      certification: d.certification ?? undefined,
      resourceCount: d._count.resources,
      hasCheckpoint: d._count.questions > 0,
      resources: d.isFree ? (freeByDot.get(d.id) ?? []) : undefined,
    })),
  };
});

/**
 * The same public shape, but only the first `take` dots.
 *
 * The home page renders a five-dot preview of one path. It was loading every
 * dot of a 158-dot path (51 KB) to show five of them, on the busiest page the
 * site has. `totalDots` carries the real count for the "N dots" caption.
 */
export const getPublicPathPreview = cache(
  async (slug: string, take: number): Promise<(CareerPath & { id: string; totalDots: number }) | null> => {
    const p = await db.careerPath.findUnique({
      where: { slug },
      select: {
        id: true, slug: true, title: true, summary: true, level: true,
        duration: true, roles: true, outcomes: true, isPublished: true, domainTag: true,
        _count: { select: { dots: true } },
        dots: {
          take,
          orderBy: { order: "asc" },
          select: {
            id: true, order: true, title: true, description: true,
            hours: true, isFree: true, certification: true,
            _count: { select: { resources: true, questions: true } },
            resources: {
              orderBy: { order: "asc" },
              select: { resource: { select: { title: true, type: true, duration: true, isPremium: true } } },
            },
          },
        },
      },
    });
    if (!p) return null;
    return {
      id: p.id,
      totalDots: p._count.dots,
      slug: p.slug,
      domainTag: p.domainTag as CareerPath["domainTag"],
      title: p.title,
      summary: p.summary,
      level: levelLabel[p.level],
      duration: p.duration,
      roles: p.roles,
      outcomes: p.outcomes,
      isPublished: p.isPublished,
      dots: p.dots.map((d) => ({
        order: d.order,
        title: d.title,
        description: d.description,
        hours: d.hours,
        isFree: d.isFree,
        certification: d.certification ?? undefined,
        resourceCount: d._count.resources,
        hasCheckpoint: d._count.questions > 0,
        resources: d.isFree
          ? d.resources.map(({ resource: r }) => ({
              title: r.title,
              type: r.type.toLowerCase() as ResourceType,
              duration: r.duration ?? "",
              isPremium: r.isPremium,
            }))
          : undefined,
      })),
    };
  },
);

/** A path for its overview page: own columns, dots with counts, no resource rows. */
export const getPathOverview = cache(async (slug: string) =>
  db.careerPath.findUnique({ where: { slug }, include: pathDotsWithCounts }),
);

/**
 * Every published path for the Explore grid — counts only, no dot rows.
 *
 * Explore needs three things per path: how many dots it has, how many the
 * student has finished, and whether it matches a search. Loading every dot to
 * work those out cost 339 KB a page view. The count comes from the database,
 * progress from `donePerPath`, and dot-title search from
 * `pathIdsMatchingDotTitle` — which only runs when something was typed.
 */
export const getPublishedPathsForBrowse = cache(
  async () =>
    db.careerPath.findMany({
      where: { isPublished: true },
      select: {
        id: true, slug: true, title: true, summary: true, roles: true,
        domainTag: true, level: true, duration: true,
        _count: { select: { dots: true } },
      },
      orderBy: [{ domainTag: "asc" }, { title: "asc" }],
    }),
);

/** How many dots this student has completed, per path. One row per path. */
export const donePerPath = cache(async (userId: string): Promise<Map<string, number>> => {
  const rows = await db.$queryRaw<{ pathId: string; done: bigint }[]>(Prisma.sql`
    SELECT d."pathId" AS "pathId", COUNT(*) AS done
    FROM "Progress" p
    JOIN "Dot" d ON d.id = p."dotId"
    WHERE p."userId" = ${userId}
    GROUP BY d."pathId"
  `);
  return new Map(rows.map((r) => [r.pathId, Number(r.done)]));
});

/**
 * The next unfinished dot in each of these paths, chosen by Postgres.
 *
 * `getMyPaths` used to load every dot of every enrolled path to find this —
 * 72 KB on the dashboard, My paths and the resume builder. `DISTINCT ON` picks
 * the lowest-order dot with no Progress row, one per path.
 */
export const nextDotPerPath = cache(async (userId: string, pathIds: string[]) => {
  if (pathIds.length === 0) return new Map<string, NextDot>();
  const rows = await db.$queryRaw<NextDot[]>(Prisma.sql`
    SELECT DISTINCT ON (d."pathId")
           d."pathId", d.id, d."order", d.title, d.description, d."isFree", d.hours
    FROM "Dot" d
    WHERE d."pathId" IN (${Prisma.join(pathIds)})
      AND NOT EXISTS (
        SELECT 1 FROM "Progress" p WHERE p."dotId" = d.id AND p."userId" = ${userId}
      )
    ORDER BY d."pathId", d."order" ASC
  `);
  return new Map(rows.map((r) => [r.pathId, r]));
});

export type NextDot = {
  pathId: string;
  id: string;
  order: number;
  title: string;
  description: string;
  isFree: boolean;
  hours: number;
};

/** The certifications this student has earned, from the dots they have finished. */
export const earnedCertifications = cache(async (userId: string): Promise<string[]> => {
  const rows = await db.progress.findMany({
    where: { userId, dot: { certification: { not: null } } },
    select: { dot: { select: { certification: true } } },
  });
  return [...new Set(rows.map((r) => r.dot.certification!))];
});

/** Paths with a dot whose title matches `q`. Only call this when `q` is set. */
export const pathIdsMatchingDotTitle = cache(async (q: string): Promise<Set<string>> => {
  if (!q) return new Set();
  const rows = await db.dot.findMany({
    where: { title: { contains: q, mode: "insensitive" }, path: { isPublished: true } },
    select: { pathId: true },
    distinct: ["pathId"],
  });
  return new Set(rows.map((r) => r.pathId));
});

/** Every published path, with just enough of each dot to count and total hours. */
export const getPublishedPathsMinimal = cache(
  async (): Promise<PathWithMinimalDots[]> =>
    db.careerPath.findMany({
      where: { isPublished: true },
      include: pathDotsMinimal,
      orderBy: [{ domainTag: "asc" }, { title: "asc" }],
    }),
);

/**
 * Total hours and dot count per published path, aggregated in the database.
 *
 * The recommendation pass scores every path and needs only these two numbers.
 * Loading each path's dots to add the hours up in Node cost 227 KB a dashboard
 * view; this returns one row per path.
 */
export const pathTotals = cache(
  async (): Promise<Map<string, { hours: number; dots: number }>> => {
    const rows = await db.dot.groupBy({
      by: ["pathId"],
      where: { path: { isPublished: true } },
      _sum: { hours: true },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.pathId, { hours: r._sum.hours ?? 0, dots: r._count._all }]));
  },
);

/**
 * Everything one dot page needs, and nothing else.
 *
 * `getPathBySlug` returns every dot with every resource — 69 KB on this data.
 * A student working through a path loads this page once per dot, so that was
 * the most-repeated read in the app. This fetches the path's own columns, the
 * one dot being read, its resources, and just the two neighbours the
 * previous/next links point at.
 */
export const getDotPage = cache(async (slug: string, order: number) => {
  const path = await db.careerPath.findUnique({
    where: { slug },
    select: {
      id: true, slug: true, title: true, domainTag: true, isPublished: true,
      _count: { select: { dots: true } },
    },
  });
  if (!path) return null;

  const [dot, neighbours] = await Promise.all([
    db.dot.findUnique({
      where: { pathId_order: { pathId: path.id, order } },
      include: { resources: { orderBy: { order: "asc" }, include: { resource: true } } },
    }),
    db.dot.findMany({
      where: { pathId: path.id, order: { in: [order - 1, order + 1] } },
      select: { order: true, title: true },
    }),
  ]);
  if (!dot) return null;

  return {
    path,
    dot,
    prev: neighbours.find((d) => d.order === order - 1) ?? null,
    next: neighbours.find((d) => d.order === order + 1) ?? null,
  };
});

/** Every published path, only the columns the recommendation cards render. */
export const getPublishedPathsBare = cache(async () =>
  db.careerPath.findMany({
    where: { isPublished: true },
    select: {
      id: true, slug: true, title: true, summary: true,
      domainTag: true, level: true, duration: true,
    },
    orderBy: [{ domainTag: "asc" }, { title: "asc" }],
  }),
);

/**
 * Only the paths a student is enrolled in.
 *
 * The previous version fetched the whole published catalogue and then threw
 * away everything the student was not enrolled in — 34 paths loaded to use two.
 */
export async function getEnrolledPaths(pathIds: string[]): Promise<PathWithLiteDots[]> {
  // Not React-cached: the key would be a fresh array each call, so it would
  // never hit. getMyPaths is itself cached, which is where the reuse happens.
  if (pathIds.length === 0) return [];
  return db.careerPath.findMany({
    where: { id: { in: pathIds }, isPublished: true },
    include: pathDotsLite,
    orderBy: [{ domainTag: "asc" }, { title: "asc" }],
  });
}

/** Map a DB path to the lightweight shape used by public components (cards, dot map). */
export function toPublicPath(p: PathWithDots): CareerPath {
  return {
    slug: p.slug,
    domainTag: p.domainTag as CareerPath["domainTag"],
    title: p.title,
    summary: p.summary,
    level: levelLabel[p.level],
    duration: p.duration,
    roles: p.roles,
    outcomes: p.outcomes,
    isPublished: p.isPublished,
    dots: p.dots.map((d) => ({
      order: d.order,
      title: d.title,
      description: d.description,
      hours: d.hours,
      isFree: d.isFree,
      certification: d.certification ?? undefined,
      resourceCount: d.resources.length,
      hasCheckpoint: d._count.questions > 0,
      resources: d.isFree
        ? d.resources.map(({ resource: r }) => ({
            title: r.title,
            type: r.type.toLowerCase() as ResourceType,
            duration: r.duration ?? "",
            isPremium: r.isPremium,
          }))
        : undefined,
    })),
  };
}

export const levelName = (l: DbLevel) => levelLabel[l];

export const getPublishedPaths = cache(async () =>
  db.careerPath.findMany({ where: { isPublished: true }, include: pathInclude, orderBy: [{ domainTag: "asc" }, { title: "asc" }] }),
);

export const getPathBySlug = cache(async (slug: string) =>
  db.careerPath.findUnique({ where: { slug }, include: pathInclude }),
);

export const getAllPathsLite = cache(async () =>
  db.careerPath.findMany({
    select: { id: true, slug: true, title: true, domainTag: true, isPublished: true, level: true, duration: true, summary: true },
    orderBy: [{ domainTag: "asc" }, { title: "asc" }],
  }),
);

export type { PathSummary };

const summarise = unstable_cache(
  async (): Promise<PathSummary[]> => {
    const [paths, dotCounts, freeCounts] = await Promise.all([
      db.careerPath.findMany({
        select: { id: true, slug: true, domainTag: true, title: true, summary: true, level: true, duration: true, isPublished: true },
        orderBy: [{ domainTag: "asc" }, { title: "asc" }],
      }),
      db.dot.groupBy({ by: ["pathId"], _count: { _all: true } }),
      db.dot.groupBy({ by: ["pathId"], where: { isFree: true }, _count: { _all: true } }),
    ]);
    const total = new Map(dotCounts.map((d) => [d.pathId, d._count._all]));
    const free = new Map(freeCounts.map((d) => [d.pathId, d._count._all]));
    return paths.map((p) => ({
      slug: p.slug,
      domainTag: p.domainTag as CareerPath["domainTag"],
      title: p.title,
      summary: p.summary,
      level: levelLabel[p.level],
      duration: p.duration,
      isPublished: p.isPublished,
      dotCount: total.get(p.id) ?? 0,
      freeCount: free.get(p.id) ?? 0,
    }));
  },
  ["path-summaries"],
  { revalidate: 3600, tags: [CATALOGUE_TAG] },
);

/** Public listings: published paths plus the drafts shown as "in the works". */
export async function publicPathSummaries() {
  return (await summarise()).filter((p) => isDomainLive(p.domainTag));
}

export const publicStats = unstable_cache(
  async () => {
    const live = liveDomains().map((d) => d.tag);
    const where = { isPublished: true, domainTag: { in: live } } as const;
    const [paths, dots, certifications] = await Promise.all([
      db.careerPath.count({ where }),
      db.dot.count({ where: { path: where } }),
      db.dot.findMany({ where: { path: where, certification: { not: null } }, select: { certification: true }, distinct: ["certification"] }),
    ]);
    return { domains: live.length, paths, dots, certifications: certifications.length };
  },
  ["public-stats"],
  { revalidate: 3600, tags: [CATALOGUE_TAG] },
);

export type DomainCounts = Record<string, { paths: number; dots: number }>;

/** Published path and dot counts per domain, for navigation and hero cards. */
export const publicDomainCounts = unstable_cache(
  async (): Promise<DomainCounts> => {
    const live = liveDomains().map((d) => d.tag);
    const where = { isPublished: true, domainTag: { in: live } } as const;
    const [paths, dots] = await Promise.all([
      db.careerPath.groupBy({ by: ["domainTag"], where, _count: { _all: true } }),
      db.dot.groupBy({ by: ["pathId"], where: { path: where }, _count: { _all: true } }),
    ]);
    const owner = new Map(
      (await db.careerPath.findMany({ where, select: { id: true, domainTag: true } })).map((p) => [p.id, p.domainTag]),
    );
    const counts: DomainCounts = {};
    for (const p of paths) counts[p.domainTag] = { paths: p._count._all, dots: 0 };
    for (const d of dots) {
      const tag = owner.get(d.pathId);
      if (tag && counts[tag]) counts[tag].dots += d._count._all;
    }
    return counts;
  },
  ["public-domain-counts"],
  { revalidate: 3600, tags: [CATALOGUE_TAG] },
);
