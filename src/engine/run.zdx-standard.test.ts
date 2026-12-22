import { describe, expect, it } from "vitest";
import type { RunIo } from "./io";
import type { ZscalerApi } from "./oneapi/client";
import { runValidation } from "./run";
import type { RunInput } from "./types";

function baseInput(): RunInput {
  return {
    siteName: "Lab",
    targets: [{ name: "Visage render", fqdn: "render1.pacs.example", port: 6100 }],
    vanityDomain: "example",
    clientId: "client",
    clientSecret: "super-secret-value",
    customerId: "72063831404183552",
    cloud: "",
    iperfEnabled: false,
    iperfHost: "",
    iperfPort: 5201,
  };
}

function ioWithApi(api: ZscalerApi): RunIo {
  return {
    os: "darwin",
    hostname: "reader",
    hardwareSerial: null,
    zccVersion: "4.8.0",
    zdxProcessRunning: true,
    logText: "",
    tcpRtt: async () => [12, 11, 13],
    api,
    iperfVersionOutput: null,
    stageIperf: async () => "",
    removeStagedIperf: async () => undefined,
    runIperf: async () => ({ code: 0, stdout: "", stderr: "" }),
  };
}

function zpaApi(): ZscalerApi {
  return {
    listDevices: async () => {
      throw new Error("OneAPI 403: Not authorized to perform this action");
    },
    getDevice: async () => ({}),
    listApplications: async () => ({}),
    listCloudPathProbes: async () => ({}),
    getCloudPath: async () => ({}),
    getApplicationMetric: async () => ({}),
    listApplicationSegments: async () => ({
      list: [
        {
          id: "seg-1",
          name: "pacs-render",
          domainNames: ["render1.pacs.example"],
          serverGroups: [{ id: "sg-1" }],
        },
      ],
    }),
    getServerGroup: async () => ({
      id: "sg-1",
      appConnectorGroups: [{ id: "acg-1", name: "PACS AC" }],
    }),
    listConnectors: async () => ({
      list: [
        {
          id: "c1",
          name: "ac-1",
          appConnectorGroupId: "acg-1",
          platform: "el9",
          currentVersion: "26.59.2",
          enabled: true,
          controlChannelStatus: "ZPN_STATUS_AUTHENTICATED",
          privateIp: "10.0.0.5",
          publicIp: "203.0.113.5",
        },
        {
          id: "c2",
          name: "ac-2",
          appConnectorGroupId: "acg-1",
          platform: "el9",
          currentVersion: "26.59.2",
          enabled: true,
          controlChannelStatus: "ZPN_STATUS_AUTHENTICATED",
          privateIp: "10.0.0.6",
          publicIp: "203.0.113.6",
        },
        {
          id: "c3",
          name: "ac-3",
          appConnectorGroupId: "acg-1",
          platform: "el9",
          currentVersion: "26.59.2",
          enabled: true,
          controlChannelStatus: "ZPN_STATUS_AUTHENTICATED",
          privateIp: "10.0.0.7",
          publicIp: "203.0.113.7",
        },
      ],
    }),
    listConnectorGroups: async () => ({
      list: [{ id: "acg-1", name: "PACS AC" }],
    }),
  };
}

describe("ZDX Standard vs App Connector checks", () => {
  it("warns ZDX Standard and still evaluates live App Connectors from ZPA", async () => {
    const report = await runValidation(baseInput(), ioWithApi(zpaApi()));
    const zdx = report.checks.find((item) => item.id === "zdx-enabled");
    const dedicated = report.checks.find((item) => item.id === "ac-dedicated");
    const resources = report.checks.find((item) => item.id === "ac-resources");

    expect(zdx?.status).toBe("warn");
    expect(zdx?.summary).toContain("ZDX Standard");
    expect(dedicated?.status).toBe("pass");
    expect(resources?.status).toBe("pass");
    expect(resources?.summary).toContain("All 3 ZPA App Connector(s) are enabled and authenticated");
    expect(resources?.summary).toContain("not exposed by the ZPA API");
    expect(resources?.evidence.some((line) => line.includes("ac-1"))).toBe(true);
    expect(JSON.stringify(report)).not.toContain("super-secret-value");
  });

  it("skips App Connector status when PACS groups are shared, not dedicated", async () => {
    const api = zpaApi();
    api.listApplicationSegments = async () => ({
      list: [
        {
          id: "seg-1",
          name: "pacs-render",
          domainNames: ["render1.pacs.example"],
          serverGroups: [{ id: "sg-1" }],
        },
        {
          id: "seg-2",
          name: "other-app",
          domainNames: ["files.example"],
          serverGroups: [{ id: "sg-1" }],
        },
      ],
    });

    const report = await runValidation(baseInput(), ioWithApi(api));
    const dedicated = report.checks.find((item) => item.id === "ac-dedicated");
    const resources = report.checks.find((item) => item.id === "ac-resources");

    expect(dedicated?.status).toBe("fail");
    expect(dedicated?.summary).toContain("shared with other-app");
    expect(resources?.status).toBe("skipped");
    expect(resources?.summary).toContain("shared with other applications");
  });
});
