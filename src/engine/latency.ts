import { THRESHOLDS } from "./thresholds";
import type { CheckStatus } from "./types";

export function scoreLatency(medianMs: number): { status: CheckStatus; summary: string } {
  if (medianMs < THRESHOLDS.rttInvestigateMs) {
    return {
      status: "pass",
      summary: `Median TCP connect ${medianMs.toFixed(1)} ms, under 35 ms.`,
    };
  }
  if (medianMs <= THRESHOLDS.rttLimitMs) {
    return {
      status: "warn",
      summary: `Median TCP connect ${medianMs.toFixed(1)} ms, within 10 ms of the 45 ms limit.`,
    };
  }
  return {
    status: "fail",
    summary: `Median TCP connect ${medianMs.toFixed(1)} ms, above the 45 ms limit.`,
  };
}
