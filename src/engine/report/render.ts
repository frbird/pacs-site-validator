import type { CheckResult, CheckStatus, SiteReport } from "../types";
import { ZSCALER_HEALTHCARE_LOGO_DATA_URI } from "./logoData";
import { buildReportPdf, pdfSafeText } from "./pdf";

export { pdfSafeText };

export function redactSecret(text: string, secret: string): string {
  if (!secret) {
    return text;
  }
  return text.split(secret).join("[redacted]");
}

export function reportJson(report: SiteReport, secret = ""): string {
  return redactSecret(JSON.stringify(report, null, 2), secret);
}

export function reportMarkdown(report: SiteReport, secret = ""): string {
  const lines = [
    `# ${report.siteName}`,
    "",
    `Overall: **${report.overall}**`,
    "",
    `- Host: ${report.hostname}`,
    `- Generated: ${report.generatedAt}`,
    "",
    "## Checks",
    "",
  ];
  for (const item of report.checks) {
    lines.push(`### ${item.title}`, "", `Status: ${item.status}`, "", item.summary, "");
    if (item.evidence.length > 0) {
      for (const line of item.evidence) {
        lines.push(`- ${line}`);
      }
      lines.push("");
    }
  }
  if (report.paths.length > 0) {
    lines.push("## Paths", "");
    for (const path of report.paths) {
      lines.push(`### ${path.target}`, "", "| Hop | Address | Class | Latency ms | Loss % |", "| --- | --- | --- | --- | --- |");
      for (const hop of path.hops) {
        lines.push(`| ${hop.hop} | ${hop.address} | ${hop.kind} | ${hop.latencyMs ?? ""} | ${hop.lossPct ?? ""} |`);
      }
      lines.push("");
    }
  }
  return redactSecret(lines.join("\n"), secret);
}

/** Split long semicolon-separated summaries into readable parts. */
export function summaryParts(summary: string): string[] {
  const parts = summary
    .split(/\s*;\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : summary.trim() ? [summary.trim()] : [];
}

function statusLabel(status: CheckStatus): string {
  switch (status) {
    case "pass":
      return "Pass";
    case "warn":
      return "Warn";
    case "fail":
      return "Fail";
    case "unknown":
      return "Unknown";
    case "skipped":
      return "Skipped";
  }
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

function renderCheck(item: CheckResult): string {
  const parts = summaryParts(item.summary);
  const summaryHtml =
    parts.length > 1
      ? `<ul class="summary-list">${parts.map((part) => `<li>${escapeHtml(part)}</li>`).join("")}</ul>`
      : `<p class="summary">${escapeHtml(parts[0] ?? "")}</p>`;
  const evidenceHtml =
    item.evidence.length > 0
      ? `<details class="evidence"><summary>Evidence (${item.evidence.length})</summary><ul>${item.evidence
          .map((line) => `<li><code>${escapeHtml(line)}</code></li>`)
          .join("")}</ul></details>`
      : "";
  return `<article class="check ${item.status}">
  <header class="check-head">
    <h2>${escapeHtml(item.title)}</h2>
    <span class="badge ${item.status}">${statusLabel(item.status)}</span>
  </header>
  ${summaryHtml}
  ${evidenceHtml}
</article>`;
}

export function reportHtml(report: SiteReport, secret = ""): string {
  const checks = report.checks.map(renderCheck).join("\n");
  const paths =
    report.paths.length === 0
      ? ""
      : `<section class="panel">
  <h2 class="panel-title">Cloud paths</h2>
  ${report.paths
    .map(
      (path) => `<div class="path-block">
    <h3>${escapeHtml(path.target)}</h3>
    <table>
      <thead><tr><th>Hop</th><th>Address</th><th>Class</th><th>Latency ms</th><th>Loss %</th></tr></thead>
      <tbody>${path.hops
        .map(
          (hop) =>
            `<tr><td>${hop.hop}</td><td>${escapeHtml(hop.address)}</td><td>${hop.kind}</td><td>${hop.latencyMs ?? ""}</td><td>${hop.lossPct ?? ""}</td></tr>`,
        )
        .join("")}</tbody>
    </table>
  </div>`,
    )
    .join("")}
</section>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(report.siteName)} — PACS site validation</title>
  <style>
    :root {
      --ink: #142033;
      --muted: #5b6b7c;
      --line: #d5dde6;
      --panel: #ffffff;
      --page: #eef3f8;
      --header: #0f2744;
      --zscaler: #00a3e0;
      --pass: #0f7a45;
      --pass-bg: #e7f6ee;
      --warn: #9a6700;
      --warn-bg: #fff6e5;
      --fail: #a12622;
      --fail-bg: #fdecea;
      --unknown: #526070;
      --unknown-bg: #eef1f4;
      --skipped: #6b7280;
      --skipped-bg: #f3f4f6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--page);
      color: var(--ink);
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      line-height: 1.5;
    }
    .shell { max-width: 920px; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; }
    .brand {
      background: var(--header);
      color: #fff;
      border-radius: 16px;
      padding: 1.25rem 1.5rem 1.4rem;
      box-shadow: 0 10px 30px rgba(15, 39, 68, 0.18);
    }
    .brand-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .brand img {
      height: 42px;
      width: auto;
      max-width: min(280px, 70vw);
      display: block;
    }
    .brand-kicker {
      margin: 0;
      font-size: 0.72rem;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #9ec9e8;
      font-weight: 600;
    }
    .brand h1 {
      margin: 0.85rem 0 0.35rem;
      font-size: clamp(1.45rem, 2.5vw, 1.9rem);
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .meta {
      margin: 0;
      color: #c5d6e8;
      font-size: 0.92rem;
    }
    .overall {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 1rem;
      padding: 0.45rem 0.75rem;
      border-radius: 999px;
      background: rgba(0, 163, 224, 0.16);
      border: 1px solid rgba(0, 163, 224, 0.35);
      font-size: 0.85rem;
      font-weight: 600;
    }
    .overall .dot {
      width: 0.55rem;
      height: 0.55rem;
      border-radius: 50%;
      background: var(--zscaler);
    }
    .overall.pass .dot { background: #3dd68c; }
    .overall.warn .dot { background: #f5b942; }
    .overall.fail .dot { background: #f07167; }
    .overall.unknown .dot, .overall.skipped .dot { background: #9aabbd; }
    .panel {
      margin-top: 1.25rem;
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 16px;
      padding: 0.35rem 0;
      overflow: hidden;
      box-shadow: 0 1px 2px rgba(20, 32, 51, 0.04);
    }
    .panel-title {
      margin: 0;
      padding: 1rem 1.25rem 0.35rem;
      font-size: 0.78rem;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .check {
      padding: 1.1rem 1.25rem;
      border-top: 1px solid var(--line);
    }
    .check:first-of-type { border-top: 0; }
    .check-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 0.55rem;
    }
    .check h2 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .badge {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .badge.pass { color: var(--pass); background: var(--pass-bg); }
    .badge.warn { color: var(--warn); background: var(--warn-bg); }
    .badge.fail { color: var(--fail); background: var(--fail-bg); }
    .badge.unknown, .badge.skipped { color: var(--unknown); background: var(--unknown-bg); }
    .summary { margin: 0; color: var(--ink); }
    .summary-list {
      margin: 0;
      padding-left: 1.15rem;
      display: grid;
      gap: 0.45rem;
    }
    .summary-list li { padding-left: 0.15rem; }
    .evidence {
      margin-top: 0.75rem;
      border-radius: 10px;
      background: #f7fafc;
      border: 1px solid var(--line);
      padding: 0.55rem 0.75rem;
    }
    .evidence summary {
      cursor: pointer;
      color: var(--muted);
      font-size: 0.85rem;
      font-weight: 600;
    }
    .evidence ul {
      margin: 0.55rem 0 0.15rem;
      padding-left: 1.1rem;
    }
    .evidence code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.78rem;
      color: #243247;
      word-break: break-word;
    }
    .path-block { padding: 0.5rem 1.25rem 1.1rem; }
    .path-block h3 { margin: 0 0 0.55rem; font-size: 1rem; }
    table { border-collapse: collapse; width: 100%; }
    th, td {
      border-bottom: 1px solid var(--line);
      text-align: left;
      padding: 0.4rem 0.5rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.8rem;
    }
    th { color: var(--muted); font-weight: 600; }
    footer {
      margin-top: 1.5rem;
      color: var(--muted);
      font-size: 0.8rem;
      text-align: center;
    }
    footer .accent { color: var(--zscaler); font-weight: 600; }
    @media print {
      body { background: #fff; }
      .shell { max-width: none; padding: 0; }
      .brand { box-shadow: none; border-radius: 0; }
      .panel { box-shadow: none; }
      .evidence { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="brand">
      <div class="brand-top">
        <img src="${ZSCALER_HEALTHCARE_LOGO_DATA_URI}" alt="Zscaler Healthcare">
        <p class="brand-kicker">Healthcare CoE</p>
      </div>
      <h1>${escapeHtml(report.siteName)}</h1>
      <p class="meta">PACS site validation · ${escapeHtml(report.hostname)} · ${escapeHtml(formatGeneratedAt(report.generatedAt))}</p>
      <div class="overall ${report.overall}"><span class="dot" aria-hidden="true"></span>Overall ${escapeHtml(statusLabel(report.overall))}</div>
    </header>
    <section class="panel">
      <h2 class="panel-title">Checks</h2>
      ${checks}
    </section>
    ${paths}
    <footer>Generated by <span class="accent">Zscaler Healthcare CoE</span> PACS site validator</footer>
  </div>
</body>
</html>`;
  return redactSecret(html, secret);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function reportPdf(report: SiteReport, secret = ""): Promise<Uint8Array> {
  return buildReportPdf(report, secret);
}
