import { THRESHOLDS } from "../thresholds";

export type IperfPresence = "compliant" | "absent" | "other";

export interface IperfPlan {
  presence: IperfPresence;
  foundVersion: string | null;
  useStaged: boolean;
  finish: "leave" | "remove-staged";
}

export function parseIperfVersion(output: string | null): string | null {
  if (!output) {
    return null;
  }
  const match = output.match(/iperf[^\d]*(\d+\.\d+(?:\.\d+)?)/i);
  return match?.[1] ?? null;
}

export function classifyIperfVersion(output: string | null): IperfPresence {
  const version = parseIperfVersion(output);
  if (!version) {
    return "absent";
  }
  return version === THRESHOLDS.iperfVersion ? "compliant" : "other";
}

export function planIperf(output: string | null): IperfPlan {
  const presence = classifyIperfVersion(output);
  const foundVersion = parseIperfVersion(output);
  if (presence === "compliant") {
    return { presence, foundVersion, useStaged: false, finish: "leave" };
  }
  return { presence, foundVersion, useStaged: true, finish: "remove-staged" };
}
