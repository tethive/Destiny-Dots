/**
 * Renders one of our markdown docs to a PDF, offline.
 *
 * Usage: npx tsx scripts/md-to-pdf.ts <input.md> <output.pdf>
 *
 * Deliberately small: headings, paragraphs, bullet and numbered lists, pipe
 * tables, block quotes, rules, and inline bold / code / strikethrough. That is
 * everything our docs in docs/ actually use. It is not a general markdown
 * engine and does not try to be.
 */
import fs from "node:fs";
import path from "node:path";
// pdfkit ships no type declarations. Node resolves this to its node build
// through the package's own export conditions; TypeScript sees the browser
// one, which is why the shape is declared by hand below.
// @ts-expect-error -- no bundled types
import PDFDocumentUntyped from "pdfkit";

type Doc = {
  page: { width: number; height: number; margins: { bottom: number } };
  x: number;
  y: number;
  pipe(s: unknown): void;
  addPage(): Doc;
  moveDown(n?: number): Doc;
  font(n: string): Doc;
  fontSize(n: number): Doc;
  fillColor(c: string): Doc;
  strokeColor(c: string): Doc;
  lineWidth(n: number): Doc;
  moveTo(x: number, y: number): Doc;
  widthOfString(t: string): number;
  lineTo(x: number, y: number): Doc;
  rect(x: number, y: number, w: number, h: number): Doc;
  fill(): Doc;
  stroke(): Doc;
  text(t: string, ...rest: unknown[]): Doc;
  heightOfString(t: string, o?: Record<string, unknown>): number;
  bufferedPageRange(): { start: number; count: number };
  switchToPage(n: number): void;
  end(): void;
};
const PDFDocument = PDFDocumentUntyped as new (o: Record<string, unknown>) => Doc;

const INK = "#111827";
const MUTED = "#6b7280";
const RULE = "#e5e7eb";
const ACCENT = "#5b21b6";
const CODE_BG = "#f3f4f6";

type Span = { text: string; bold?: boolean; code?: boolean; strike?: boolean };

/** Splits inline markdown into styled spans. */
function spans(text: string): Span[] {
  const out: Span[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|~~[^~]+~~)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index!;
    if (i > last) out.push({ text: text.slice(last, i) });
    const t = m[0];
    if (t.startsWith("**")) out.push({ text: t.slice(2, -2), bold: true });
    else if (t.startsWith("~~")) out.push({ text: t.slice(2, -2), strike: true });
    else out.push({ text: t.slice(1, -1), code: true });
    last = i + t.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

function stripMd(s: string) {
  return s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("usage: md-to-pdf <input.md> <output.pdf>");

  const md = fs.readFileSync(input, "utf8").split("\n");
  const doc = new PDFDocument({
    size: "A4",
    // Needed for the footer pass: without it pages flush as they are made
    // and bufferedPageRange only ever reports the current one.
    bufferPages: true,
    margins: { top: 64, bottom: 64, left: 56, right: 56 },
    info: {
      Title: path.basename(input, ".md").replace(/[-_]/g, " "),
      Author: "Destiny Dots",
      CreationDate: new Date(),
    },
  });
  const stream = fs.createWriteStream(output);
  doc.pipe(stream);
  const W = doc.page.width - 56 * 2;

  const need = (h: number) => {
    if (doc.y + h > doc.page.height - 64) doc.addPage();
  };

  const writeSpans = (list: Span[], size: number, indent = 0) => {
    doc.fontSize(size);
    const width = W - indent;
    // Measure first so the whole run can move to a new page together.
    const plain = list.map((s) => s.text).join("");
    need(doc.heightOfString(plain, { width }) + 4);
    const startX = 56 + indent;
    doc.x = startX;
    list.forEach((s, i) => {
      doc.font(s.code ? "Courier" : s.bold ? "Helvetica-Bold" : "Helvetica")
        .fillColor(s.code ? ACCENT : INK)
        .text(s.text, { width, continued: i < list.length - 1, strike: s.strike });
    });
    doc.fillColor(INK).font("Helvetica");
    doc.x = 56;
  };

  const table = (rows: string[][]) => {
    const [head, ...body] = rows;
    // Weight columns by the longest cell, but never below the longest single
    // word: a column narrower than that breaks words mid-way ("Accountabilit
    // y"), which looks like a bug in the document rather than in the layout.
    doc.fontSize(8.5).font("Helvetica");
    const longestWord = head.map((_, c) =>
      Math.max(...rows.map((r) =>
        Math.max(0, ...stripMd(r[c] ?? "").split(/\s+/).map((word) => doc.widthOfString(word))))));
    const raw = head.map((_, c) => Math.max(...rows.map((r) => stripMd(r[c] ?? "").length)));
    const total = raw.reduce((a, b) => a + b, 0) || 1;
    const floors = longestWord.map((n) => n + 12);
    let w = raw.map((n, c) => Math.max(floors[c], (n / total) * W));
    // Rescale only the columns that are above their floor, so the floors hold.
    const over = w.reduce((a, b) => a + b, 0) - W;
    if (over > 0) {
      const slack = w.reduce((a, b, c) => a + Math.max(0, b - floors[c]), 0);
      if (slack > 0) w = w.map((n, c) => n - Math.max(0, n - floors[c]) * Math.min(1, over / slack));
    } else {
      const scale = W / w.reduce((a, b) => a + b, 0);
      w = w.map((n) => n * scale);
    }

    const row = (cells: string[], bold: boolean) => {
      doc.fontSize(8.5).font(bold ? "Helvetica-Bold" : "Helvetica");
      const h = Math.max(...cells.map((c, i) =>
        doc.heightOfString(stripMd(c), { width: w[i] - 10 }))) + 8;
      need(h + 2);
      const top = doc.y;
      let x = 56;
      cells.forEach((c, i) => {
        doc.fillColor(bold ? INK : "#374151")
          .text(stripMd(c), x + 5, top + 4, { width: w[i] - 10 });
        x += w[i];
      });
      doc.y = top + h;
      doc.moveTo(56, doc.y).lineTo(56 + W, doc.y).strokeColor(RULE).lineWidth(0.5).stroke();
      doc.x = 56;
    };

    need(40);
    doc.moveTo(56, doc.y).lineTo(56 + W, doc.y).strokeColor(RULE).lineWidth(0.5).stroke();
    row(head, true);
    for (const r of body) row(r, false);
    doc.moveDown(0.6);
    doc.fillColor(INK).font("Helvetica");
  };

  let i = 0;
  let first = true;
  while (i < md.length) {
    const line = md[i];

    if (!line.trim()) { doc.moveDown(0.45); i++; continue; }

    // Pipe table
    if (/^\|/.test(line) && /^\|[\s:|-]+\|$/.test(md[i + 1] ?? "")) {
      const rows: string[][] = [];
      while (i < md.length && /^\|/.test(md[i])) {
        if (!/^\|[\s:|-]+\|$/.test(md[i])) {
          rows.push(md[i].replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        }
        i++;
      }
      table(rows);
      continue;
    }

    // Fenced code block
    if (/^```/.test(line)) {
      i++;
      const code: string[] = [];
      while (i < md.length && !/^```/.test(md[i])) { code.push(md[i]); i++; }
      i++; // closing fence
      doc.font("Courier").fontSize(8.5);
      const body = code.join("\n");
      const hh = doc.heightOfString(body, { width: W - 20 }) + 14;
      need(hh);
      const top = doc.y;
      doc.rect(56, top, W, hh).fillColor(CODE_BG).fill();
      doc.fillColor("#1f2937").text(body, 56 + 10, top + 7, { width: W - 20 });
      doc.y = top + hh;
      doc.x = 56;
      doc.font("Helvetica").fillColor(INK).moveDown(0.5);
      continue;
    }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const size = [20, 14.5, 11.5, 10][level - 1];
      if (level === 1 && !first) doc.addPage();
      doc.moveDown(level === 1 ? 0 : 0.7);
      need(size + 16);
      doc.font("Helvetica-Bold").fontSize(size).fillColor(level <= 2 ? INK : "#374151")
        .text(stripMd(h[2]), 56, doc.y, { width: W });
      if (level === 1) {
        doc.moveDown(0.3);
        doc.moveTo(56, doc.y).lineTo(56 + W, doc.y).strokeColor(ACCENT).lineWidth(1.5).stroke();
      }
      doc.moveDown(0.35).font("Helvetica").fillColor(INK);
      first = false;
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      doc.moveDown(0.3); need(10);
      doc.moveTo(56, doc.y).lineTo(56 + W, doc.y).strokeColor(RULE).lineWidth(0.5).stroke();
      doc.moveDown(0.5); i++; continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < md.length && /^>\s?/.test(md[i])) { quote.push(md[i].replace(/^>\s?/, "")); i++; }
      const text = quote.join(" ").trim();
      doc.fontSize(9.5);
      const hh = doc.heightOfString(stripMd(text), { width: W - 22 }) + 10;
      need(hh);
      const top = doc.y;
      doc.rect(56, top, 3, hh - 4).fillColor(ACCENT).fill();
      doc.fillColor("#374151").font("Helvetica-Oblique")
        .text(stripMd(text), 56 + 14, top + 2, { width: W - 22 });
      doc.font("Helvetica").fillColor(INK).moveDown(0.4);
      continue;
    }

    const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
    const numbered = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (bullet || numbered) {
      const depth = Math.floor((bullet ?? numbered)![1].length / 2);
      const marker = bullet ? "•" : `${numbered![2]}.`;
      const body = (bullet ? bullet[2] : numbered![3])
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
      const indent = 12 + depth * 14;
      doc.fontSize(9.5);
      need(doc.heightOfString(stripMd(body), { width: W - indent - 14 }) + 4);
      const top = doc.y;
      doc.font("Helvetica").fillColor(MUTED).text(marker, 56 + indent, top, { width: 12 });
      doc.y = top;
      writeSpans(spans(body), 9.5, indent + 14);
      i++;
      continue;
    }

    writeSpans(spans(line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")), 9.5);
    i++;
  }

  // Footer on every page.
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    // The footer sits inside the bottom margin. pdfkit treats writing below
    // the text area as an overflow and starts another page — which added a
    // blank one at the end — so the margin is dropped for this pass only.
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED)
      .text(`Destiny Dots · ${path.basename(input)} · page ${p + 1} of ${range.count}`,
        56, doc.page.height - 42, { width: W, align: "center", lineBreak: false });
  }

  doc.end();
  stream.on("finish", () => {
    const { size } = fs.statSync(output);
    console.log(`wrote ${output} (${(size / 1024).toFixed(1)} KB, ${range.count} pages)`);
  });
}

main();
