import { classifyAddress, sameAddress } from "../ip";
import type { HopClass, HopView } from "../types";

export interface RawHop {
  address: string;
  latencyMs: number | null;
  lossPct: number | null;
}

export interface EdgeAnalysis {
  hops: HopView[];
  clientEdgeHop: number | null;
  connectorHop: number | null;
  connectorToEdgeHops: number | null;
  connectorEgressPublic: boolean;
}

export function toHopViews(raw: RawHop[]): HopView[] {
  return raw.map((hop, index) => ({
    hop: index + 1,
    address: hop.address,
    latencyMs: hop.latencyMs,
    lossPct: hop.lossPct,
    kind: classifyAddress(hop.address),
  }));
}

function isEdgeClass(kind: HopClass): boolean {
  return kind === "internet" || kind === "zscaler";
}

/** Client edge, then hop count from an App Connector address to the nearest public hop. */
export function analyzePath(raw: RawHop[], connectorAddresses: string[]): EdgeAnalysis {
  const hops = toHopViews(raw);
  let clientEdgeHop: number | null = null;
  for (let index = 0; index < hops.length; index += 1) {
    const hop = hops[index];
    const next = hops[index + 1];
    if (!hop || !next) {
      break;
    }
    if (hop.kind === "internal" && isEdgeClass(next.kind)) {
      clientEdgeHop = hop.hop;
      break;
    }
  }

  const connector = hops.find((hop) =>
    connectorAddresses.some((address) => sameAddress(address, hop.address)),
  );
  if (!connector) {
    return {
      hops,
      clientEdgeHop,
      connectorHop: null,
      connectorToEdgeHops: null,
      connectorEgressPublic: false,
    };
  }
  if (connector.kind === "internet") {
    return {
      hops,
      clientEdgeHop,
      connectorHop: connector.hop,
      connectorToEdgeHops: 0,
      connectorEgressPublic: true,
    };
  }
  const publicHops = hops.filter((hop) => hop.kind === "internet");
  if (publicHops.length === 0) {
    return {
      hops,
      clientEdgeHop,
      connectorHop: connector.hop,
      connectorToEdgeHops: null,
      connectorEgressPublic: false,
    };
  }
  const nearest = publicHops.reduce((best, hop) =>
    Math.abs(hop.hop - connector.hop) < Math.abs(best.hop - connector.hop) ? hop : best,
  );
  return {
    hops,
    clientEdgeHop,
    connectorHop: connector.hop,
    connectorToEdgeHops: Math.abs(nearest.hop - connector.hop),
    connectorEgressPublic: false,
  };
}
