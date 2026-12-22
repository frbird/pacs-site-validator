import { describe, expect, it } from "vitest";
import {
  devicesFromPayload,
  hashHardwareSerial,
  hopsFromPayload,
  matchApplication,
  resolveZdxDevice,
  serialFromDeviceDetail,
} from "./normalize";

describe("ZDX device serial matching", () => {
  it("hashes the local serial the way ZDX stores hw_serial", async () => {
    expect(await hashHardwareSerial("QQVCKK9F2F")).toBe(
      "8abae07e56216abb26720ebe972d5d4301c5c8394d5bfdcd38159cc36c2e9e94",
    );
  });

  it("reads hardware.hw_serial from device detail", () => {
    expect(
      serialFromDeviceDetail({
        id: 168477433,
        hardware: { hw_serial: "8abae07e56216abb26720ebe972d5d4301c5c8394d5bfdcd38159cc36c2e9e94" },
      }),
    ).toBe("8abae07e56216abb26720ebe972d5d4301c5c8394d5bfdcd38159cc36c2e9e94");
  });

  it("resolves by serial when the list name is not the hostname", async () => {
    const devices = devicesFromPayload({
      devices: [{ id: 168477433, name: "Disabled(Mac14,9...)", userid: 1 }],
    });
    const resolved = await resolveZdxDevice(devices, {
      hostname: "Mac.user.home-dal.castletx.net",
      hardwareSerial: "QQVCKK9F2F",
      getDevice: async () => ({
        id: 168477433,
        name: "Disabled(Mac14,9...)",
        hardware: { hw_serial: "8abae07e56216abb26720ebe972d5d4301c5c8394d5bfdcd38159cc36c2e9e94" },
      }),
    });
    expect(resolved?.match).toBe("serial");
    expect(resolved?.device.id).toBe("168477433");
  });

  it("falls back to hostname when serial is missing", async () => {
    const devices = devicesFromPayload({
      devices: [{ id: "10", name: "reader.site.local" }],
    });
    const resolved = await resolveZdxDevice(devices, {
      hostname: "reader.site.local",
      hardwareSerial: null,
      getDevice: async () => {
        throw new Error("should not fetch detail");
      },
    });
    expect(resolved?.match).toBe("hostname");
    expect(resolved?.device.id).toBe("10");
  });
});

describe("ZDX application matching", () => {
  it("matches only on hostname and port", () => {
    const apps = [
      {
        id: "88039",
        name: "ignored-name",
        endpoints: [{ host: "perftest.cloud.visageimaging.com", port: 443 }],
      },
    ];
    expect(matchApplication(apps, "perftest.cloud.visageimaging.com", 443)?.id).toBe("88039");
    expect(matchApplication(apps, "perftest.cloud.visageimaging.com", 6100)).toBeNull();
    expect(matchApplication(apps, "other.example.com", 443)).toBeNull();
  });

  it("does not match host-only rows without a port", () => {
    const apps = [
      {
        id: "1",
        name: "x",
        endpoints: [{ host: "perftest.zerotrusthealthcare.ai", port: null }],
      },
    ];
    expect(matchApplication(apps, "perftest.zerotrusthealthcare.ai", 5201)).toBeNull();
  });

  it("flattens nested ZDX cloudpath legs into hops", () => {
    const hops = hopsFromPayload([
      {
        timestamp: 100,
        cloudpath: [
          {
            src: "client",
            dst: "egress",
            hops: [
              { ip: "10.0.0.1", latency_avg: 3, pkt_sent: 5, pkt_rcvd: 5 },
              { ip: "", latency_avg: -1, pkt_sent: 5, pkt_rcvd: 0 },
              { ip: "8.8.8.8", latency_avg: 12, pkt_sent: 5, pkt_rcvd: 5 },
            ],
          },
          {
            src: "egress",
            dst: "broker",
            hops: [{ ip: "100.64.1.1", latency_avg: 20, pkt_sent: 5, pkt_rcvd: 4 }],
          },
        ],
      },
    ]);
    expect(hops).toEqual([
      { address: "10.0.0.1", latencyMs: 3, lossPct: 0 },
      { address: "*", latencyMs: null, lossPct: 100 },
      { address: "8.8.8.8", latencyMs: 12, lossPct: 0 },
      { address: "100.64.1.1", latencyMs: 20, lossPct: 20 },
    ]);
  });
});
