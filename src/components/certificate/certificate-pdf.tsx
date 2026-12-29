import path from "node:path";

import { Document, Font, Image as PdfImage, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

export type CertificateView = {
  code: string;
  recipient: string;
  pathTitle: string;
  dotCount: number;
  issuedAt: Date;
  verifyUrl: string;
  organisation: string;
};

// Great Vibes (SIL OFL 1.1; licence beside the file). Registered once at module
// load, which is before anything renders.
Font.register({
  family: "GreatVibes",
  src: path.join(process.cwd(), "public/fonts/GreatVibes-Regular.ttf"),
});

const day = (d: Date) =>
  d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// The artwork is 1536x1024, so the page keeps its 3:2 shape at A4's width
// rather than being squeezed to A4's 1.414 and turning the medallion oval.
const W = 842;
const H = 561.33;

// Colours lifted from the artwork itself.
const ink = "#1e1145";
const bodyInk = "#2a1c5c";
const gold = "#b07c34";
const muted = "#6b5e9a";

/** Great Vibes covers Latin only. A Tamil or Devanagari name would come out as
 *  empty boxes, so anything outside that range keeps the serif italic. */
const LATIN_NAME = /^[\p{Script=Latin}\p{M}\p{Zs}'.\u2019-]+$/u;

/** Long names have to come down or they run past the frame. The script face is
 *  set much larger because its letters fill far less of the em than a serif. */
function nameType(n: string) {
  if (!LATIN_NAME.test(n)) {
    return { fontFamily: "Times-Italic", fontSize: n.length > 30 ? 25 : n.length > 22 ? 31 : 38, top: 257 };
  }
  // Great Vibes draws roughly one em from the top of its swashes to the foot of
  // its descenders, so the band between the line above and the gold rule caps
  // the size. `top` keeps the name centred on that band at every size.
  if (n.length > 30) return { fontFamily: "GreatVibes", fontSize: 36, top: 262 };
  if (n.length > 22) return { fontFamily: "GreatVibes", fontSize: 42, top: 259 };
  return { fontFamily: "GreatVibes", fontSize: 50, top: 255 };
}

/** The plinth is a fixed shape, so the path title is fitted to it. */
function plinthType(title: string) {
  if (title.length > 30) return { fontSize: 11, letterSpacing: 1.2 };
  if (title.length > 20) return { fontSize: 14, letterSpacing: 2 };
  return { fontSize: 18, letterSpacing: 3 };
}

const centred = { position: "absolute" as const, left: 0, width: W, textAlign: "center" as const };

const s = StyleSheet.create({
  page: { width: W, height: H, fontFamily: "Helvetica", color: ink },
  plate: { position: "absolute", top: 0, left: 0, width: W, height: H },

  header: { position: "absolute", top: 24, left: 0, width: W, flexDirection: "row", justifyContent: "center", alignItems: "center" },
  medallion: { width: 86, height: 86 },
  headerBar: { width: 1, height: 46, backgroundColor: "#8d7fc4", marginLeft: 18, marginRight: 18 },
  wordmark: { fontSize: 25, fontFamily: "Helvetica-Bold", letterSpacing: 1.6, color: ink },
  tagline: { marginTop: 7, fontSize: 8.6, fontFamily: "Helvetica-Bold", letterSpacing: 2.1, color: "#4a3a9e" },

  title: { ...centred, top: 122, fontSize: 53, fontFamily: "Times-Bold", letterSpacing: 2, color: ink },
  subtitle: { ...centred, top: 191, fontSize: 13.5, fontFamily: "Helvetica", letterSpacing: 5.2, color: bodyInk },

  certify: { ...centred, top: 230, fontSize: 18, fontFamily: "Times-Italic", color: bodyInk },
  name: { ...centred, color: ink },
  completed: { ...centred, top: 326, fontSize: 14, fontFamily: "Times-Italic", color: bodyInk },

  plinth: { position: "absolute", top: 358, left: 219, width: 404, textAlign: "center", color: "#ffffff", fontFamily: "Helvetica-Bold" },

  recognition: { ...centred, top: 403, fontSize: 12.5, fontFamily: "Times-Italic", color: bodyInk },

  cellA: { position: "absolute", top: 459, left: 81, width: 233, textAlign: "center" },
  cellB: { position: "absolute", top: 459, left: 339, width: 208, textAlign: "center" },
  cellC: { position: "absolute", top: 459, left: 564, width: 162, textAlign: "center" },
  label: { fontSize: 7.5, fontFamily: "Helvetica-Bold", letterSpacing: 1.6, color: muted },
  value: { marginTop: 7, fontSize: 11, fontFamily: "Times-Roman", color: ink },
  code: { marginTop: 7, fontSize: 11.5, fontFamily: "Courier-Bold", letterSpacing: 0.8, color: gold },

  fine: { ...centred, top: 509, fontSize: 6.4, color: muted },
  foot: { ...centred, top: 529, fontSize: 9, fontFamily: "Helvetica-Bold", letterSpacing: 3.4, color: bodyInk },
});

export function CertificateDocument({
  certificate,
  logo,
  plate,
}: {
  certificate: CertificateView;
  logo?: Buffer;
  plate?: Buffer;
}) {
  const c = certificate;
  return (
    <Document
      title={`${c.organisation} certificate ${c.code}`}
      author={c.organisation}
      subject={`${c.pathTitle} — certificate of completion`}
    >
      <Page size={[W, H]} style={s.page}>
        {/* `fixed` puts the plate in the page background. Without it the image
            paints over every later element and the whole certificate comes out blank. */}
        {plate ? <PdfImage style={s.plate} src={plate} fixed /> : null}

        <View style={s.header}>
          {logo ? <PdfImage style={s.medallion} src={logo} /> : null}
          <View style={s.headerBar} />
          <View>
            <Text style={s.wordmark}>{c.organisation.toUpperCase()}</Text>
            <Text style={s.tagline}>EXPLORE · LEARN · CHOOSE · GROW</Text>
          </View>
        </View>

        <Text style={s.title}>CERTIFICATE</Text>
        <Text style={s.subtitle}>OF PATH COMPLETION</Text>

        <Text style={s.certify}>This is to certify that</Text>
        <Text style={[s.name, nameType(c.recipient)]}>{c.recipient}</Text>
        <Text style={s.completed}>
          has completed all {c.dotCount} milestones on the career path
        </Text>

        <Text style={[s.plinth, plinthType(c.pathTitle)]}>{c.pathTitle.toUpperCase()}</Text>

        <Text style={s.recognition}>
          In recognition of dedication, curiosity and commitment to continuous learning.
        </Text>

        <View style={s.cellA}>
          <Text style={s.label}>ISSUED BY</Text>
          <Text style={s.value}>{c.organisation}</Text>
        </View>
        <View style={s.cellB}>
          <Text style={s.label}>CERTIFICATE ID</Text>
          <Text style={s.code}>{c.code}</Text>
        </View>
        <View style={s.cellC}>
          <Text style={s.label}>ISSUED ON</Text>
          <Text style={s.value}>{day(c.issuedAt)}</Text>
        </View>

        <Text style={s.fine}>
          Verify at {c.verifyUrl} · Records completion of a {c.organisation} learning path; not an accredited
          qualification.
        </Text>
        <Text style={s.foot}>EXPLORE · LEARN · CHOOSE · GROW</Text>
      </Page>
    </Document>
  );
}
