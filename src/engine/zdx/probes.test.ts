import { describe, expect, it } from "vitest";
import { hostMatches, matchProbeEndpoint, probeEndpointsFromLog } from "./probes";

const sampleLog = `
2026-12-18 02:16:38.130492(-0600)[64045:47536176] DBG ZTT: run: In domain=perftest.cloud.visageimaging.com stime=1797560198 proto=TCP app=Visage Backend appid=88039 monid=323749 isLT=0 isLite=0 pathWebmonid=323748 maxHopCount=30 maxPacketCount=5 tcpPort=443 udpPort=33434
2026-12-18 02:18:18.088872(-0600)[64045:47536176] DBG ZTT: run: In domain=perftest2.cloud.visageimaging.com stime=1797560298 proto=TCP app=Visage Render appid=88047 monid=323756 isLT=0 isLite=0 pathWebmonid=0 maxHopCount=30 maxPacketCount=5 tcpPort=6100 udpPort=33434
{"config":{"app_id":88185,"app_name":"Visage ZPA Iperf Throughput","domain":"perftest2.cloud.visageimaging.com","mon_id":323800,"tcp_port":5201}}
`;

describe("ZDX probe host:port inventory", () => {
  it("parses domain + tcpPort from UPM traceroute lines", () => {
    const endpoints = probeEndpointsFromLog(sampleLog);
    expect(endpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          appId: "88039",
          probeId: "323749",
          host: "perftest.cloud.visageimaging.com",
          port: 443,
          appName: "Visage Backend",
        }),
        expect.objectContaining({
          appId: "88047",
          probeId: "323756",
          host: "perftest2.cloud.visageimaging.com",
          port: 6100,
        }),
        expect.objectContaining({
          appId: "88185",
          probeId: "323800",
          host: "perftest2.cloud.visageimaging.com",
          port: 5201,
        }),
      ]),
    );
  });

  it("matches only on host and port", () => {
    const endpoints = probeEndpointsFromLog(sampleLog);
    expect(matchProbeEndpoint(endpoints, "perftest.cloud.visageimaging.com", 443)?.appId).toBe("88039");
    expect(matchProbeEndpoint(endpoints, "perftest.cloud.visageimaging.com", 6100)).toBeNull();
    expect(matchProbeEndpoint(endpoints, "perftest.zerotrusthealthcare.ai", 5201)).toBeNull();
  });

  it("supports wildcard hosts", () => {
    expect(hostMatches("*.zerotrusthealthcare.ai", "perftest.zerotrusthealthcare.ai")).toBe(true);
    expect(hostMatches("*.zerotrusthealthcare.ai", "other.example.com")).toBe(false);
  });
});
