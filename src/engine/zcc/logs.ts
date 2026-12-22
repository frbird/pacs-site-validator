export interface LogIssue {
  severity: "fail" | "warn";
  summary: string;
  line: string;
}

const LINE_PATTERNS: { severity: "fail" | "warn"; summary: string; pattern: RegExp }[] = [
  { severity: "fail", summary: "ZPA server down", pattern: /SERVER_DOWN_ERROR/i },
  { severity: "fail", summary: "TLS handshake failure", pattern: /handshake fail|tls alert/i },
  { severity: "fail", summary: "No ZPA brokers available", pattern: /no brokers available/i },
  {
    severity: "fail",
    summary: "Tunnel driver or service error",
    pattern: /driver not loaded|tunnel service (failed|error)|wfp callout/i,
  },
];

export function issuesFromLogs(text: string): LogIssue[] {
  const issues: LogIssue[] = [];
  let drops = 0;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    for (const candidate of LINE_PATTERNS) {
      if (candidate.pattern.test(trimmed)) {
        issues.push({
          severity: candidate.severity,
          summary: candidate.summary,
          line: trimmed.slice(0, 240),
        });
        break;
      }
    }
    if (/zpa.*(disconnect|tunnel down)|tunnel (down|flap)/i.test(trimmed)) {
      drops += 1;
    }
  }
  if (drops >= 5) {
    issues.push({
      severity: "warn",
      summary: `Repeated tunnel drops (${drops} matching lines)`,
      line: `${drops} disconnect or tunnel-down lines in the scanned logs`,
    });
  }
  return issues.slice(0, 12);
}
