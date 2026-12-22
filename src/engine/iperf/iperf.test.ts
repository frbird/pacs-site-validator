import { describe, expect, it } from "vitest";
import { runValidation } from "../run";
import type { RunIo } from "../io";
import type { RunInput } from "../types";
import { iperfFailureDetail, isTransientIperfError, parseIperfJson, scoreThroughput } from "./parse";
import { planIperf } from "./version";

const fixture = {
  end: {
    sum_received: { bits_per_second: 320_000_000, bytes: 1 },
    sum_sent: { bits_per_second: 320_000_000, seconds: 57, retransmits: 4 },
  },
  server_output_json: { start: { version: "iperf 3.16" } },
};

describe("iperf scoring", () => {
  it("reads receiver Mbps and scores the floors", () => {
    expect(parseIperfJson(JSON.stringify(fixture)).mbps).toBe(320);
    expect(scoreThroughput(149).status).toBe("fail");
    expect(scoreThroughput(150).status).toBe("warn");
    expect(scoreThroughput(299).status).toBe("warn");
    expect(scoreThroughput(300).status).toBe("pass");
    expect(scoreThroughput(300).summary).toContain("500");
    expect(scoreThroughput(500).status).toBe("pass");
    expect(scoreThroughput(500).summary).not.toContain("under the 500");
  });

  it("surfaces the JSON error field instead of truncated stdout", () => {
    expect(
      iperfFailureDetail(
        JSON.stringify({
          start: { connected: [] },
          intervals: [],
          end: {},
          error: "control socket has closed unexpectedly",
        }),
        "",
      ),
    ).toBe("control socket has closed unexpectedly");
  });

  it("treats control-socket and busy errors as transient", () => {
    expect(isTransientIperfError("control socket has closed unexpectedly")).toBe(true);
    expect(isTransientIperfError("the server is busy running a test. try again later")).toBe(true);
    expect(isTransientIperfError("parameter error")).toBe(false);
  });

  it("runs iperf before latency TCP probes on the same host:port", async () => {
    const order: string[] = [];
    const input: RunInput = {
      siteName: "Lab",
      targets: [
        { name: "a", fqdn: "perftest.example", port: 5201 },
        { name: "b", fqdn: "perftest.example", port: 5201 },
      ],
      vanityDomain: "",
      clientId: "",
      clientSecret: "",
      customerId: "",
      cloud: "",
      iperfEnabled: true,
      iperfHost: "perftest.example",
      iperfPort: 5201,
    };
    const io: RunIo = {
      os: "darwin",
      hostname: "reader",
      hardwareSerial: null,
      zccVersion: "4.8.0",
      zdxProcessRunning: false,
      logText: "",
      tcpRtt: async () => {
        order.push("rtt");
        return [12, 11, 13];
      },
      api: null,
      iperfVersionOutput: null,
      stageIperf: async () => {
        order.push("stage");
        return "/tmp/iperf3";
      },
      removeStagedIperf: async () => undefined,
      runIperf: async () => {
        order.push("iperf");
        return {
          code: 0,
          stdout: JSON.stringify({
            end: { sum_received: { bits_per_second: 400_000_000 }, sum_sent: { seconds: 57, retransmits: 1 } },
            server_output_json: { start: { version: "iperf 3.21" } },
          }),
          stderr: "",
        };
      },
    };
    const report = await runValidation(input, io);
    expect(order[0]).toBe("stage");
    expect(order[1]).toBe("iperf");
    expect(order.filter((step) => step === "rtt")).toHaveLength(1);
    expect(report.checks.find((item) => item.id === "iperf")?.status).toBe("pass");
  });

  it("stages a missing or non-3.21 client and leaves a compliant one", () => {
    expect(planIperf(null)).toMatchObject({ presence: "absent", useStaged: true, finish: "remove-staged" });
    expect(planIperf("iperf 3.16 (cJSON)")).toMatchObject({ presence: "other", useStaged: true, finish: "remove-staged" });
    expect(planIperf("iperf 3.21")).toMatchObject({ presence: "compliant", useStaged: false, finish: "leave" });
  });

  it("skips a disabled test and does not record a direct-path ratio", async () => {
    const input: RunInput = {
      siteName: "Lab",
      targets: [],
      vanityDomain: "",
      clientId: "",
      clientSecret: "super-secret-value",
      customerId: "",
      cloud: "",
      iperfEnabled: false,
      iperfHost: "",
      iperfPort: 5201,
    };
    const io: RunIo = {
      os: "darwin",
      hostname: "reader",
      hardwareSerial: null,
      zccVersion: "4.8.0",
      zdxProcessRunning: false,
      logText: "",
      tcpRtt: async () => [],
      api: null,
      iperfVersionOutput: null,
      stageIperf: async () => "",
      removeStagedIperf: async () => undefined,
      runIperf: async () => ({ code: 0, stdout: "", stderr: "" }),
    };
    const report = await runValidation(input, io);
    expect(report.checks.find((item) => item.id === "iperf")?.status).toBe("skipped");
    expect(JSON.stringify(report)).not.toContain("super-secret-value");
    expect(JSON.stringify(report)).not.toContain("retention");
  });
});
