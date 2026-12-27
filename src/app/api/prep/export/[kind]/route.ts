import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { attemptsCsv, bookmarksCsv } from "@/server/prep/exports";

/** CSV of a student's own prep data. Only ever their own rows. */
export async function GET(_request: Request, ctx: RouteContext<"/api/prep/export/[kind]">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { kind } = await ctx.params;
  if (kind !== "tests" && kind !== "bookmarks") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const csv = kind === "tests" ? await attemptsCsv(session.user.id) : await bookmarksCsv(session.user.id);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="destiny-dots-${kind}-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
