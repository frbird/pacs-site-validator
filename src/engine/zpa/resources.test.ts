import { describe, expect, it } from "vitest";
import type { ConnectorView } from "./normalize";
import { assessConnectorResources } from "./resources";

function connector(partial: Partial<ConnectorView> & Pick<ConnectorView, "id" | "name">): ConnectorView {
  return {
    groupId: "g1",
    platform: "el9",
    version: "26.59.2",
    status: "ZPN_STATUS_AUTHENTICATED",
    enabled: true,
    privateIp: "10.0.0.1",
    publicIp: "203.0.113.1",
    cpuPercent: null,
    memoryPercent: null,
    ...partial,
  };
}

describe("assessConnectorResources", () => {
  it("passes when ZPA returns authenticated connectors", () => {
    const view = assessConnectorResources([
      connector({ id: "1", name: "ac-1" }),
      connector({ id: "2", name: "ac-2" }),
      connector({ id: "3", name: "ac-3" }),
    ]);
    expect(view.status).toBe("pass");
    expect(view.summary).toContain("All 3 ZPA App Connector(s) are enabled and authenticated");
    expect(view.summary).toContain("not exposed by the ZPA API");
    expect(view.evidence).toHaveLength(3);
  });

  it("warns when some connectors are offline", () => {
    const view = assessConnectorResources([
      connector({ id: "1", name: "ac-1" }),
      connector({ id: "2", name: "ac-2", enabled: false, status: "ZPN_STATUS_DISCONNECTED" }),
    ]);
    expect(view.status).toBe("warn");
    expect(view.summary).toContain("1 of 2");
  });

  it("fails when no connectors are online", () => {
    const view = assessConnectorResources([
      connector({ id: "1", name: "ac-1", enabled: false, status: "ZPN_STATUS_DISCONNECTED" }),
    ]);
    expect(view.status).toBe("fail");
  });
});
