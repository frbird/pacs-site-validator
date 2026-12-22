export type CheckStatus = "pass" | "warn" | "fail" | "unknown" | "skipped";

export interface CheckResult {
  id: string;
  title: string;
  status: CheckStatus;
  summary: string;
  evidence: string[];
}

export type HopClass = "internal" | "zscaler" | "internet" | "unknown";

export interface HopView {
  hop: number;
  address: string;
  latencyMs: number | null;
  lossPct: number | null;
  kind: HopClass;
}

export interface PathView {
  target: string;
  hops: HopView[];
}

export interface SiteReport {
  siteName: string;
  generatedAt: string;
  hostname: string;
  checks: CheckResult[];
  paths: PathView[];
  overall: CheckStatus;
}

export interface PacsTarget {
  name: string;
  fqdn: string;
  port: number;
}

export interface RunInput {
  siteName: string;
  targets: PacsTarget[];
  vanityDomain: string;
  clientId: string;
  clientSecret: string;
  customerId: string;
  cloud: string;
  iperfEnabled: boolean;
  iperfHost: string;
  iperfPort: number;
}

export function overallStatus(checks: CheckResult[]): CheckStatus {
  const active = checks.filter((check) => check.status !== "skipped");
  if (active.length === 0) {
    return "skipped";
  }
  if (active.some((check) => check.status === "fail")) {
    return "fail";
  }
  if (active.some((check) => check.status === "warn")) {
    return "warn";
  }
  if (active.some((check) => check.status === "unknown")) {
    return "unknown";
  }
  return "pass";
}

export function check(
  id: string,
  title: string,
  status: CheckStatus,
  summary: string,
  evidence: string[] = [],
): CheckResult {
  return { id, title, status, summary, evidence };
}
