import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { CertificateDocument } from "@/components/certificate/certificate-pdf";
import { getSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";
import { certificateForUser } from "@/server/certificates";

export async function GET(_request: Request, ctx: RouteContext<"/api/certificates/[code]/pdf">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { code } = await ctx.params;
  if (!/^DD-\d{4}-[A-Z0-9]{6}$/.test(code)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const certificate = await certificateForUser(code, session.user.id);
  if (!certificate) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const brand = (f: string) => readFile(path.join(process.cwd(), "public/brand", f)).catch(() => undefined);
  const [logo, plate] = await Promise.all([brand("logo-badge.png"), brand("certificate-plate.png")]);
  const pdf = await renderToBuffer(
    <CertificateDocument
      certificate={{
        code: certificate.code,
        recipient: certificate.recipient,
        pathTitle: certificate.pathTitle,
        dotCount: certificate.dotCount,
        issuedAt: certificate.issuedAt,
        verifyUrl: new URL(`/verify/${certificate.code}`, siteConfig.url).toString().replace(/^https?:\/\//, ""),
        organisation: siteConfig.name,
      }}
      logo={logo}
      plate={plate}
    />,
  );
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${certificate.code}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
