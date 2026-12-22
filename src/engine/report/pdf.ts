import {
  PDFDocument,
  PDFFont,
  PDFImage,
  PDFPage,
  StandardFonts,
  rgb,
  type RGB,
} from "pdf-lib";
import type { CheckResult, CheckStatus, SiteReport } from "../types";
import { ZSCALER_HEALTHCARE_LOGO_DATA_URI } from "./logoData";

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = 48;
const PAD = 18;

function hex(value: string): RGB {
  const n = Number.parseInt(value.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const color = {
  ink: hex("#142033"),
  muted: hex("#5b6b7c"),
  line: hex("#d5dde6"),
  page: hex("#eef3f8"),
  header: hex("#0f2744"),
  white: hex("#ffffff"),
  blue: hex("#00a3e0"),
  kicker: hex("#9ec9e8"),
  meta: hex("#c5d6e8"),
  evidenceBg: hex("#f7fafc"),
  evidenceInk: hex("#243247"),
  pillBg: hex("#123e5c"),
  pillBorder: hex("#1d6f96"),
};

const statusColors: Record<CheckStatus, { fg: RGB; bg: RGB; dot: RGB }> = {
  pass: { fg: hex("#0f7a45"), bg: hex("#e7f6ee"), dot: hex("#3dd68c") },
  warn: { fg: hex("#9a6700"), bg: hex("#fff6e5"), dot: hex("#f5b942") },
  fail: { fg: hex("#a12622"), bg: hex("#fdecea"), dot: hex("#f07167") },
  unknown: { fg: hex("#526070"), bg: hex("#eef1f4"), dot: hex("#9aabbd") },
  skipped: { fg: hex("#6b7280"), bg: hex("#f3f4f6"), dot: hex("#9aabbd") },
};

function statusLabel(status: CheckStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function summaryParts(summary: string): string[] {
  const parts = summary
    .split(/\s*;\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : summary.trim() ? [summary.trim()] : [];
}

function redactSecret(text: string, secret: string): string {
  return secret ? text.split(secret).join("[redacted]") : text;
}

/** Standard PDF fonts only encode WinAnsi. Replace characters they cannot draw. */
export function pdfSafeText(
  text: string,
  font: { widthOfTextAtSize: (text: string, size: number) => number },
): string {
  const mapped = text
    .replaceAll("→", "->")
    .replaceAll("←", "<-")
    .replaceAll("↔", "<->")
    .replaceAll("⇒", "=>")
    .replaceAll("•", "-")
    .replaceAll("\t", "    ");
  return [...mapped]
    .map((char) => {
      if (char === "\n" || char === "\r") {
        return char;
      }
      try {
        font.widthOfTextAtSize(char, 10);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replaceAll("\r", "").split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      if (font.widthOfTextAtSize(word, size) > width) {
        if (current) {
          lines.push(current);
          current = "";
        }
        let chunk = "";
        for (const char of word) {
          if (chunk && font.widthOfTextAtSize(chunk + char, size) > width) {
            lines.push(chunk);
            chunk = char;
          } else {
            chunk += char;
          }
        }
        current = chunk;
        continue;
      }
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) {
      lines.push(current);
    }
  }
  return lines;
}

function decodeLogo(): Uint8Array {
  const base64 = ZSCALER_HEALTHCARE_LOGO_DATA_URI.split(",")[1] ?? "";
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
}

class Layout {
  page!: PDFPage;
  y = 0;
  readonly pages: PDFPage[] = [];

  constructor(private readonly doc: PDFDocument) {
    this.newPage();
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: color.page });
    this.y = PAGE_H - MARGIN;
  }

  fits(height: number): boolean {
    return this.y - height >= BOTTOM;
  }

  text(value: string, x: number, baseline: number, size: number, font: PDFFont, fill: RGB): void {
    if (value) {
      this.page.drawText(value, { x, y: baseline, size, font, color: fill });
    }
  }

  panel(top: number, bottom: number): void {
    const height = top - bottom;
    if (height <= 0) {
      return;
    }
    this.page.drawRectangle({
      x: MARGIN,
      y: bottom,
      width: CONTENT_W,
      height,
      color: color.white,
      borderColor: color.line,
      borderWidth: 0.7,
    });
  }
}

function drawHeader(
  layout: Layout,
  fonts: Fonts,
  report: SiteReport,
  clean: (text: string) => string,
  logo: PDFImage | undefined,
): void {
  const top = layout.y;
  const height = 164;
  const bottom = top - height;
  layout.page.drawRectangle({
    x: MARGIN,
    y: bottom,
    width: CONTENT_W,
    height,
    color: color.header,
  });

  if (logo) {
    const logoH = 38;
    const logoW = logoH * (logo.width / logo.height);
    layout.page.drawImage(logo, {
      x: MARGIN + PAD,
      y: top - 16 - logoH,
      width: logoW,
      height: logoH,
    });
  }

  const kicker = "HEALTHCARE COE";
  const kickerW = fonts.bold.widthOfTextAtSize(kicker, 8);
  layout.text(kicker, MARGIN + CONTENT_W - PAD - kickerW, top - 34, 8, fonts.bold, color.kicker);

  const titleLines = wrapText(clean(report.siteName || "Unnamed site"), fonts.bold, 20, CONTENT_W - PAD * 2);
  layout.text(titleLines[0] ?? "", MARGIN + PAD, top - 82, 20, fonts.bold, color.white);

  const meta = clean(
    `PACS site validation · ${report.hostname} · ${formatGeneratedAt(report.generatedAt)}`,
  );
  const metaLine = wrapText(meta, fonts.regular, 9, CONTENT_W - PAD * 2)[0] ?? "";
  layout.text(metaLine, MARGIN + PAD, top - 102, 9, fonts.regular, color.meta);

  const overall = `Overall ${statusLabel(report.overall)}`;
  const pillW = fonts.bold.widthOfTextAtSize(overall, 9) + 30;
  const pillH = 22;
  const pillX = MARGIN + PAD;
  const pillY = bottom + 16;
  layout.page.drawRectangle({
    x: pillX,
    y: pillY,
    width: pillW,
    height: pillH,
    color: color.pillBg,
    borderColor: color.pillBorder,
    borderWidth: 0.8,
  });
  layout.page.drawCircle({
    x: pillX + 12,
    y: pillY + pillH / 2,
    size: 3.5,
    color: statusColors[report.overall].dot,
  });
  layout.text(overall, pillX + 21, pillY + 7, 9, fonts.bold, color.white);

  layout.y = bottom - 16;
}

function drawBadge(layout: Layout, fonts: Fonts, status: CheckStatus, right: number, top: number): number {
  const label = statusLabel(status).toUpperCase();
  const width = fonts.bold.widthOfTextAtSize(label, 7.5) + 14;
  const height = 14;
  const palette = statusColors[status];
  layout.page.drawRectangle({
    x: right - width,
    y: top - height,
    width,
    height,
    color: palette.bg,
  });
  const textW = fonts.bold.widthOfTextAtSize(label, 7.5);
  layout.text(label, right - width + (width - textW) / 2, top - 10.2, 7.5, fonts.bold, palette.fg);
  return width;
}

interface FlowLine {
  text: string;
  x: number;
  size: number;
  height: number;
  font: PDFFont;
  fill: RGB;
  bullet?: boolean;
  evidence?: boolean;
  evidenceTop?: boolean;
  evidenceBottom?: boolean;
  divider?: boolean;
  heading?: { title: string[]; status: CheckStatus };
  section?: string;
  pathTitle?: string;
  tableHeader?: boolean;
  tableRow?: { values: string[]; alt: boolean };
}

const innerX = MARGIN + PAD;
const innerRight = MARGIN + CONTENT_W - PAD;
const innerW = innerRight - innerX;

function checkLines(
  item: CheckResult,
  fonts: Fonts,
  clean: (text: string) => string,
  cleanMono: (text: string) => string,
  divider: boolean,
): FlowLine[] {
  const lines: FlowLine[] = [];
  if (divider) {
    lines.push({ text: "", x: innerX, size: 1, height: 1, font: fonts.regular, fill: color.line, divider: true });
  }
  lines.push({ text: "", x: innerX, size: 1, height: 10, font: fonts.regular, fill: color.ink });

  const badgeW = fonts.bold.widthOfTextAtSize(statusLabel(item.status).toUpperCase(), 7.5) + 14;
  const title = wrapText(clean(item.title), fonts.bold, 11.5, innerW - badgeW - 14);
  lines.push({
    text: "",
    x: innerX,
    size: 11.5,
    height: Math.max(18, title.length * 15),
    font: fonts.bold,
    fill: color.ink,
    heading: { title, status: item.status },
  });
  lines.push({ text: "", x: innerX, size: 1, height: 5, font: fonts.regular, fill: color.ink });

  const parts = summaryParts(clean(item.summary));
  const list = parts.length > 1;
  for (const part of parts) {
    const wrapped = wrapText(part, fonts.regular, 9.5, innerW - (list ? 12 : 0));
    wrapped.forEach((text, index) => {
      lines.push({
        text,
        x: innerX + (list ? 12 : 0),
        size: 9.5,
        height: 13,
        font: fonts.regular,
        fill: color.ink,
        bullet: list && index === 0,
      });
    });
    if (list) {
      lines.push({ text: "", x: innerX, size: 1, height: 3, font: fonts.regular, fill: color.ink });
    }
  }

  if (item.evidence.length > 0) {
    lines.push({ text: "", x: innerX, size: 1, height: 7, font: fonts.regular, fill: color.ink });
    lines.push({
      text: `Evidence (${item.evidence.length})`,
      x: innerX + 17,
      size: 8.5,
      height: 20,
      font: fonts.bold,
      fill: color.muted,
      evidence: true,
      evidenceTop: true,
    });
    // Prefix only the first wrapped line of each evidence item.
    const prefixed: string[] = [];
    for (const line of item.evidence) {
      const wrapped = wrapText(cleanMono(line), fonts.mono, 8, innerW - 32);
      wrapped.forEach((text, index) => prefixed.push(index === 0 ? `- ${text}` : `  ${text}`));
    }
    prefixed.forEach((text, index) => {
      lines.push({
        text,
        x: innerX + 8,
        size: 8,
        height: 11,
        font: fonts.mono,
        fill: color.evidenceInk,
        evidence: true,
        evidenceBottom: index === prefixed.length - 1,
      });
    });
  }
  lines.push({ text: "", x: innerX, size: 1, height: 10, font: fonts.regular, fill: color.ink });
  return lines;
}

/** Draw flow lines inside a white panel, continuing the panel on later pages. */
function drawFlow(layout: Layout, fonts: Fonts, lines: FlowLine[]): void {
  let index = 0;
  let tableHeader: FlowLine | undefined;
  while (index < lines.length) {
    if (!layout.fits(lines[index]!.height + 4) && layout.y < PAGE_H - MARGIN) {
      layout.newPage();
    }
    if (lines[index]!.tableRow && tableHeader) {
      lines.splice(index, 0, tableHeader);
    }
    const segmentTop = layout.y;
    let cursor = layout.y;
    let end = index;
    while (end < lines.length && cursor - lines[end]!.height >= BOTTOM) {
      cursor -= lines[end]!.height;
      end += 1;
    }
    if (end === index) {
      end = index + 1;
      cursor -= lines[index]!.height;
    }
    layout.panel(segmentTop, cursor);
    let y = segmentTop;
    for (let i = index; i < end; i += 1) {
      drawFlowLine(layout, fonts, lines[i]!, y);
      if (lines[i]!.tableHeader) {
        tableHeader = lines[i];
      } else if (!lines[i]!.tableRow) {
        tableHeader = undefined;
      }
      y -= lines[i]!.height;
    }
    layout.y = cursor;
    index = end;
    if (index < lines.length) {
      layout.newPage();
    }
  }
}

function drawFlowLine(layout: Layout, fonts: Fonts, line: FlowLine, top: number): void {
  if (line.section) {
    layout.text(line.section, innerX, top - 17, 8, fonts.bold, color.muted);
    return;
  }
  if (line.divider) {
    layout.page.drawLine({
      start: { x: MARGIN, y: top },
      end: { x: MARGIN + CONTENT_W, y: top },
      thickness: 0.6,
      color: color.line,
    });
    return;
  }
  if (line.heading) {
    line.heading.title.forEach((text, index) => {
      layout.text(text, innerX, top - 13 - index * 15, 11.5, fonts.bold, color.ink);
    });
    drawBadge(layout, fonts, line.heading.status, innerRight, top - 1);
    return;
  }
  if (line.pathTitle) {
    layout.text(line.pathTitle, innerX, top - 14, 10.5, fonts.bold, color.ink);
    return;
  }
  if (line.tableHeader || line.tableRow) {
    drawTableRow(layout, fonts, line, top);
    return;
  }
  if (line.evidence) {
    const bottomPad = line.evidenceBottom ? 5 : 0;
    layout.page.drawRectangle({
      x: innerX,
      y: top - line.height - bottomPad,
      width: innerW,
      height: line.height + bottomPad,
      color: color.evidenceBg,
      borderColor: color.line,
      borderWidth: 0.4,
    });
    // Cover internal borders between evidence lines.
    if (!line.evidenceTop) {
      layout.page.drawRectangle({
        x: innerX + 0.5,
        y: top - 1,
        width: innerW - 1,
        height: 2,
        color: color.evidenceBg,
      });
    }
    if (line.evidenceTop) {
      layout.page.drawSvgPath("M 0 0 L 0 7 L 5 3.5 Z", {
        x: innerX + 8,
        y: top - 6,
        color: color.muted,
      });
    }
    if (!line.evidenceBottom) {
      layout.page.drawRectangle({
        x: innerX + 0.5,
        y: top - line.height - 1,
        width: innerW - 1,
        height: 2,
        color: color.evidenceBg,
      });
    }
  }
  if (line.bullet) {
    layout.page.drawCircle({ x: innerX + 4, y: top - 8, size: 1.5, color: color.blue });
  }
  const baseline = line.evidenceTop ? top - 13 : top - line.height + (line.height - line.size) / 2 + 1;
  layout.text(line.text, line.x, baseline, line.size, line.font, line.fill);
}

const columns = [
  { label: "Hop", width: 44 },
  { label: "Address", width: 190 },
  { label: "Class", width: 100 },
  { label: "Latency ms", width: 90 },
  { label: "Loss %", width: innerW - 44 - 190 - 100 - 90 },
];

function drawTableRow(layout: Layout, fonts: Fonts, line: FlowLine, top: number): void {
  const header = Boolean(line.tableHeader);
  const values = header ? columns.map((column) => column.label) : (line.tableRow?.values ?? []);
  layout.page.drawRectangle({
    x: innerX,
    y: top - line.height,
    width: innerW,
    height: line.height,
    color: header ? hex("#f3f7fb") : line.tableRow?.alt ? hex("#f8fafc") : color.white,
  });
  layout.page.drawLine({
    start: { x: innerX, y: top - line.height },
    end: { x: innerX + innerW, y: top - line.height },
    thickness: 0.5,
    color: color.line,
  });
  let x = innerX;
  values.forEach((value, index) => {
    const column = columns[index]!;
    layout.text(
      wrapText(value, fonts.mono, 8, column.width - 10)[0] ?? "",
      x + 5,
      top - 11,
      8,
      fonts.mono,
      header ? color.muted : color.ink,
    );
    x += column.width;
  });
}

function blank(fonts: Fonts, height: number): FlowLine {
  return { text: "", x: innerX, size: 1, height, font: fonts.regular, fill: color.ink };
}

export async function buildReportPdf(report: SiteReport, secret = ""): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const clean = (text: string) => pdfSafeText(redactSecret(text, secret), fonts.regular);
  const cleanMono = (text: string) => pdfSafeText(redactSecret(text, secret), fonts.mono);
  doc.setTitle(clean(`${report.siteName} - PACS site validation`));
  doc.setAuthor("Zscaler Healthcare CoE");

  let logo: PDFImage | undefined;
  try {
    logo = await doc.embedPng(decodeLogo());
  } catch {
    logo = undefined;
  }

  const layout = new Layout(doc);
  drawHeader(layout, fonts, report, clean, logo);

  const checks: FlowLine[] = [
    { text: "", x: innerX, size: 8, height: 26, font: fonts.bold, fill: color.muted, section: "CHECKS" },
  ];
  report.checks.forEach((item, index) => {
    checks.push(...checkLines(item, fonts, clean, cleanMono, index > 0));
  });
  drawFlow(layout, fonts, checks);

  if (report.paths.length > 0) {
    layout.y -= 16;
    if (!layout.fits(90)) {
      layout.newPage();
    }
    const paths: FlowLine[] = [
      { text: "", x: innerX, size: 8, height: 26, font: fonts.bold, fill: color.muted, section: "CLOUD PATHS" },
    ];
    for (const path of report.paths) {
      paths.push(blank(fonts, 8));
      paths.push({
        text: "",
        x: innerX,
        size: 10.5,
        height: 20,
        font: fonts.bold,
        fill: color.ink,
        pathTitle: clean(path.target),
      });
      paths.push({
        text: "",
        x: innerX,
        size: 8,
        height: 16,
        font: fonts.mono,
        fill: color.muted,
        tableHeader: true,
      });
      path.hops.forEach((hop, index) => {
        paths.push({
          text: "",
          x: innerX,
          size: 8,
          height: 16,
          font: fonts.mono,
          fill: color.ink,
          tableRow: {
            alt: index % 2 === 1,
            values: [
              String(hop.hop),
              cleanMono(hop.address),
              clean(hop.kind),
              hop.latencyMs == null ? "" : String(hop.latencyMs),
              hop.lossPct == null ? "" : String(hop.lossPct),
            ],
          },
        });
      });
      paths.push(blank(fonts, 10));
    }
    drawFlow(layout, fonts, paths);
  }

  const footer = "Generated by Zscaler Healthcare CoE PACS site validator";
  layout.pages.forEach((page, index) => {
    const width = fonts.regular.widthOfTextAtSize(footer, 8);
    page.drawText(footer, {
      x: (PAGE_W - width) / 2,
      y: 25,
      size: 8,
      font: fonts.regular,
      color: color.muted,
    });
    const number = `${index + 1} / ${layout.pages.length}`;
    page.drawText(number, {
      x: PAGE_W - MARGIN - fonts.regular.widthOfTextAtSize(number, 8),
      y: 25,
      size: 8,
      font: fonts.regular,
      color: color.muted,
    });
  });
  return doc.save();
}