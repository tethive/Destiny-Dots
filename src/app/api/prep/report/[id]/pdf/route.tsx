import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { InterviewReportDocument } from "@/components/prep/report-pdf";
import { getSession } from "@/lib/session";
import { reportPdfData } from "@/server/prep/exports";

/** The interview report as a PDF. Ownership is enforced inside reportPdfData. */
export async function GET(_request: Request, ctx: RouteContext<"/api/prep/report/[id]/pdf">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const data = await reportPdfData(session.user.id, id);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const pdf = await renderToBuffer(<InterviewReportDocument data={data} />);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="interview-report-${stamp}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
