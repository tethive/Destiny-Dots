import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

/**
 * The interview report as a file a student can hand to a placement cell.
 *
 * Styled to match the invoice PDF, so anything leaving Destiny Dots on paper
 * looks like it came from the same place. Helvetica only — the bundled fonts
 * have no Devanagari or rupee glyph, and a missing glyph prints as a blank box.
 */

export type ReportPdfData = {
  candidateName: string;
  interviewType: string;
  companyName: string | null;
  roleTitle: string | null;
  dateStr: string;
  durationLabel: string;
  questionsAnswered: number;
  questionsTotal: number;
  /** Null when the round could not be marked. The document says so plainly. */
  marked: null | {
    overallScore: number;
    ratingBand: string;
    dimensions: { label: string; score: number }[];
    strengths: string[];
    weaknesses: string[];
    improvementPlan: string[];
    summary: string;
  };
  transcript: { order: number; question: string; answer: string; score: number | null; comment: string | null }[];
};

const ink = "#1c1830";
const muted = "#6b6880";
const line = "#e4e1ee";
const accent = "#5b3fd6";

const s = StyleSheet.create({
  page: { padding: 40, fontFamily: "Helvetica", fontSize: 10, color: ink, lineHeight: 1.45 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  brand: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  accent: { color: accent },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", textAlign: "right" },
  muted: { color: muted },
  label: { color: muted, fontSize: 8, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 3 },
  rule: { borderBottomWidth: 1, borderBottomColor: line, marginVertical: 14 },
  metaGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 12 },
  metaCell: { width: "25%", marginBottom: 10 },
  scoreBox: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  scoreNum: { fontSize: 40, fontFamily: "Helvetica-Bold", color: accent },
  scoreOf: { fontSize: 12, color: muted, marginLeft: 4, marginBottom: 6 },
  band: { fontSize: 12, fontFamily: "Helvetica-Bold", marginLeft: 16 },
  section: { marginTop: 16 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  dimRow: { flexDirection: "row", alignItems: "center", marginBottom: 5 },
  dimLabel: { width: 130, fontSize: 9 },
  track: { flex: 1, height: 6, backgroundColor: "#efedf7", borderRadius: 3 },
  fill: { height: 6, backgroundColor: accent, borderRadius: 3 },
  dimScore: { width: 44, textAlign: "right", fontSize: 9, fontFamily: "Helvetica-Bold" },
  bullet: { flexDirection: "row", marginBottom: 3 },
  dot: { width: 10, color: accent },
  qBlock: { marginBottom: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: line },
  qHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 3 },
  qNum: { fontSize: 9, fontFamily: "Helvetica-Bold", color: accent },
  qText: { fontSize: 10, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  aText: { fontSize: 9, color: "#3a3550" },
  comment: { fontSize: 9, color: muted, marginTop: 4, fontStyle: "italic" },
  notice: { backgroundColor: "#fdf3f3", borderLeftWidth: 3, borderLeftColor: "#c8484f", padding: 10, marginTop: 8 },
  foot: { position: "absolute", bottom: 26, left: 40, right: 40, fontSize: 8, color: muted, textAlign: "center" },
});

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function InterviewReportDocument({ data }: { data: ReportPdfData }) {
  return (
    <Document title={`Interview report — ${data.candidateName}`}>
      <Page size="A4" style={s.page}>
        <View style={s.row}>
          <View>
            <Text style={s.brand}>
              Destiny <Text style={s.accent}>Dots</Text>
            </Text>
            <Text style={[s.muted, { fontSize: 9 }]}>Interview practice report</Text>
          </View>
          <View>
            <Text style={s.title}>{data.interviewType}</Text>
            <Text style={[s.muted, { fontSize: 9, textAlign: "right" }]}>{data.dateStr}</Text>
          </View>
        </View>

        <View style={s.rule} />

        <View style={s.metaGrid}>
          <View style={s.metaCell}>
            <Text style={s.label}>Candidate</Text>
            <Text>{data.candidateName}</Text>
          </View>
          <View style={s.metaCell}>
            <Text style={s.label}>Target company</Text>
            <Text>{data.companyName ?? "Not set"}</Text>
          </View>
          <View style={s.metaCell}>
            <Text style={s.label}>Target role</Text>
            <Text>{data.roleTitle ?? "Not set"}</Text>
          </View>
          <View style={s.metaCell}>
            <Text style={s.label}>Length</Text>
            <Text>{data.durationLabel}</Text>
          </View>
          <View style={s.metaCell}>
            <Text style={s.label}>Questions</Text>
            <Text>
              {data.questionsAnswered} of {data.questionsTotal} answered
            </Text>
          </View>
        </View>

        {data.marked ? (
          <>
            <View style={s.section}>
              <Text style={s.label}>Overall</Text>
              <View style={s.scoreBox}>
                <Text style={s.scoreNum}>{Math.round(data.marked.overallScore)}</Text>
                <Text style={s.scoreOf}>/ 100</Text>
                <Text style={s.band}>{data.marked.ratingBand}</Text>
              </View>
            </View>

            {data.marked.dimensions.length > 0 && (
              <View style={s.section}>
                <Text style={s.h2}>How it broke down</Text>
                {data.marked.dimensions.map((d) => (
                  <View key={d.label} style={s.dimRow}>
                    <Text style={s.dimLabel}>{d.label}</Text>
                    <View style={s.track}>
                      <View style={[s.fill, { width: `${clamp(d.score)}%` }]} />
                    </View>
                    <Text style={s.dimScore}>{Math.round(d.score)}</Text>
                  </View>
                ))}
              </View>
            )}

            {data.marked.summary ? (
              <View style={s.section}>
                <Text style={s.h2}>Summary</Text>
                <Text>{data.marked.summary}</Text>
              </View>
            ) : null}

            {data.marked.strengths.length > 0 && (
              <View style={s.section}>
                <Text style={s.h2}>What went well</Text>
                {data.marked.strengths.map((t, i) => (
                  <View key={i} style={s.bullet}>
                    <Text style={s.dot}>•</Text>
                    <Text style={{ flex: 1 }}>{t}</Text>
                  </View>
                ))}
              </View>
            )}

            {data.marked.weaknesses.length > 0 && (
              <View style={s.section}>
                <Text style={s.h2}>What to work on</Text>
                {data.marked.weaknesses.map((t, i) => (
                  <View key={i} style={s.bullet}>
                    <Text style={s.dot}>•</Text>
                    <Text style={{ flex: 1 }}>{t}</Text>
                  </View>
                ))}
              </View>
            )}

            {data.marked.improvementPlan.length > 0 && (
              <View style={s.section}>
                <Text style={s.h2}>Your plan</Text>
                {data.marked.improvementPlan.map((t, i) => (
                  <View key={i} style={s.bullet}>
                    <Text style={s.dot}>{i + 1}.</Text>
                    <Text style={{ flex: 1 }}>{t}</Text>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : (
          <View style={s.notice}>
            <Text style={{ fontFamily: "Helvetica-Bold", marginBottom: 3 }}>This round was not marked</Text>
            <Text style={s.muted}>
              The AI reviewer was unavailable when this round finished, so there is no score. The questions and
              answers below are exactly as they were given. Ask for the report again from the round&apos;s page to
              have it marked.
            </Text>
          </View>
        )}

        <Text style={s.foot} fixed>
          Practice report generated by Destiny Dots. Not an assessment by any employer named above.
        </Text>
      </Page>

      {data.transcript.length > 0 && (
        <Page size="A4" style={s.page}>
          <Text style={[s.h2, { fontSize: 14, marginBottom: 12 }]}>Questions and answers</Text>
          {data.transcript.map((q) => (
            <View key={q.order} style={s.qBlock} wrap={false}>
              <View style={s.qHead}>
                <Text style={s.qNum}>Question {q.order}</Text>
                {q.score !== null ? <Text style={s.qNum}>{Math.round(q.score)} / 100</Text> : null}
              </View>
              <Text style={s.qText}>{q.question}</Text>
              <Text style={s.aText}>{q.answer || "— not answered —"}</Text>
              {q.comment ? <Text style={s.comment}>{q.comment}</Text> : null}
            </View>
          ))}
          <Text style={s.foot} fixed>
            Practice report generated by Destiny Dots. Not an assessment by any employer named above.
          </Text>
        </Page>
      )}
    </Document>
  );
}
