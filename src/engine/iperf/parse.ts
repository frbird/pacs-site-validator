import { THRESHOLDS } from "../thresholds";
import type { CheckStatus } from "../types";

export interface IperfMetrics {
  mbps: number | null;
  retransmits: number | null;
  seconds: number | null;
  serverVersion: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function numberish(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function iperfArgs(host: string, port: number): string[] {
  return [
    "-c",
    host,
    "-p",
    String(port),
    "-R",
    "-t",
    String(THRESHOLDS.iperfSeconds),
    "-O",
    String(THRESHOLDS.iperfOmitSeconds),
    "-P",
    String(THRESHOLDS.iperfStreams),
    "-w",
    THRESHOLDS.iperfWindow,
    "--json",
    "--get-server-output",
  ];
}

export function parseIperfJson(text: string): IperfMetrics {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return { mbps: null, retransmits: null, seconds: null, serverVersion: null };
  }
  const root = asRecord(payload);
  const end = asRecord(root?.end);
  const received = asRecord(end?.sum_received);
  const sent = asRecord(end?.sum_sent);
  const bits = numberish(received?.bits_per_second);
  const serverJson = asRecord(root?.server_output_json);
  const serverStart = asRecord(serverJson?.start);
  let serverVersion = typeof serverStart?.version === "string" ? serverStart.version : null;
  if (!serverVersion && typeof root?.server_output_text === "string") {
    const match = root.server_output_text.match(/iperf\s+([0-9]+\.[0-9]+[^\s]*)/i);
    serverVersion = match?.[1] ?? null;
  }
  return {
    mbps: bits === null ? null : bits / 1e6,
    retransmits: numberish(sent?.retransmits),
    seconds: numberish(sent?.seconds),
    serverVersion,
  };
}

/** Errors that usually clear if the single-client iperf3 server is given a moment. */
export function isTransientIperfError(detail: string): boolean {
  const text = detail.toLowerCase();
  return (
    text.includes("control socket has closed") ||
    text.includes("server is busy") ||
    text.includes("unable to receive control message") ||
    text.includes("connection reset") ||
    text.includes("the other side may have stopped")
  );
}

/** Prefer the JSON `error` field over a truncated stdout dump. */
export function iperfFailureDetail(stdout: string, stderr: string): string {
  const trimmedOut = stdout.trim();
  if (trimmedOut) {
    try {
      const payload = JSON.parse(trimmedOut) as unknown;
      const root = asRecord(payload);
      if (typeof root?.error === "string" && root.error.trim()) {
        return root.error.trim();
      }
    } catch {
      // Fall through to raw text.
    }
  }
  const trimmedErr = stderr.trim();
  if (trimmedErr) {
    return trimmedErr.slice(0, 500);
  }
  if (trimmedOut) {
    return trimmedOut.slice(0, 500);
  }
  return "no iperf output";
}

export function scoreThroughput(mbps: number): { status: CheckStatus; summary: string } {
  const rounded = mbps.toFixed(1);
  if (mbps < THRESHOLDS.floorFailMbps) {
    return { status: "fail", summary: `${rounded} Mbps, under the 150 Mbps floor.` };
  }
  if (mbps < THRESHOLDS.tomoMinMbps) {
    return { status: "warn", summary: `${rounded} Mbps, under the 300 Mbps tomography floor.` };
  }
  if (mbps < THRESHOLDS.targetMbps) {
    return {
      status: "pass",
      summary: `${rounded} Mbps, at or above 300 Mbps and under the 500 Mbps planning target.`,
    };
  }
  return { status: "pass", summary: `${rounded} Mbps, at or above the 500 Mbps planning target.` };
}
