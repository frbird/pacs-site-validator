import { describe, expect, it } from "vitest";
import type { SiteReport } from "../types";
import { reportHtml, reportJson, reportPdf, summaryParts } from "./render";

const report: SiteReport = {
  siteName: "Clinic",
  generatedAt: "2026-12-17T00:00:00.000Z",
  hostname: "reader",
  overall: "pass",
  paths: [],
  checks: [
    {
      id: "zcc-version",
      title: "Installed ZCC version",
      status: "pass",
      summary: "ZCC 4.8.0 is installed.",
      evidence: ["hostname=reader"],
    },
  ],
};

describe("reportJson", () => {
  it("keeps statuses and strips a secret that leaked into evidence", () => {
    const leaked: SiteReport = {
      ...report,
      checks: [{ ...report.checks[0]!, evidence: ["token super-secret-value"] }],
    };
    const json = reportJson(leaked, "super-secret-value");
    expect(json).toContain('"status": "pass"');
    expect(json).toContain("ZCC 4.8.0 is installed.");
    expect(json).not.toContain("super-secret-value");
  });
});

describe("reportHtml", () => {
  it("embeds Zscaler Healthcare branding and splits dense dedicated summaries", () => {
    const dense: SiteReport = {
      ...report,
      overall: "fail",
      checks: [
        {
          id: "ac-dedicated",
          title: "Dedicated App Connectors",
          status: "fail",
          summary:
            "PACS connectors: shared with file-share, 1 connector(s); Backup connectors: shared with kubectl API, 2 connector(s)",
          evidence: [],
        },
      ],
    };
    const html = reportHtml(dense, "super-secret-value");
    expect(html).toContain("Zscaler Healthcare");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("Healthcare CoE");
    expect(html).toContain("--zscaler: #00a3e0");
    expect(html).toContain('class="badge fail"');
    expect(html).toContain("summary-list");
    expect(html).toContain("<li>PACS connectors:");
    expect(html).toContain("<li>Backup connectors:");
    expect(html).not.toContain("super-secret-value");
  });
});

describe("reportPdf", () => {
  it("exports evidence that contains an arrow the standard PDF font cannot encode", async () => {
    const withArrow: SiteReport = {
      ...report,
      checks: [
        {
          ...report.checks[0]!,
          evidence: ["perftest.zerotrusthealthcare.ai:5201 → app 93355 (iperf test), probe 343309"],
        },
      ],
    };
    const bytes = await reportPdf(withArrow, "");
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("summaryParts", () => {
  it("splits semicolon-separated groups", () => {
    expect(summaryParts("A; B; C")).toEqual(["A", "B", "C"]);
    expect(summaryParts("single line")).toEqual(["single line"]);
  });
});
