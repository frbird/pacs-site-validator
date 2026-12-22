import { describe, expect, it } from "vitest";
import { analyzePath } from "./path";

const hops = [
  { address: "10.0.0.5", latencyMs: 1, lossPct: 0 },
  { address: "10.0.0.1", latencyMs: 2, lossPct: 0 },
  { address: "8.8.8.8", latencyMs: 12, lossPct: 0 },
  { address: "100.64.1.1", latencyMs: 14, lossPct: 0 },
  { address: "203.0.113.9", latencyMs: 20, lossPct: 1 },
  { address: "10.1.1.8", latencyMs: 21, lossPct: 0 },
  { address: "10.1.1.9", latencyMs: 22, lossPct: 0 },
];

describe("analyzePath", () => {
  it("counts hops from the connector to the nearest public address", () => {
    const analysis = analyzePath(hops, ["10.1.1.8"]);
    expect(analysis.clientEdgeHop).toBe(2);
    expect(analysis.connectorHop).toBe(6);
    expect(analysis.connectorToEdgeHops).toBe(1);
  });

  it("is unknown when the connector address is absent", () => {
    const analysis = analyzePath(hops, ["10.9.9.9"]);
    expect(analysis.connectorHop).toBeNull();
    expect(analysis.connectorToEdgeHops).toBeNull();
    expect(analysis.hops).toHaveLength(7);
  });
});
