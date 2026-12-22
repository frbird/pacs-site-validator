import { describe, expect, it } from "vitest";
import { brokerLabel, brokersFromLogs } from "./brokers";
import { issuesFromLogs } from "./logs";
import { latestTunnel } from "./tunnel";

describe("zcc parsers", () => {
  it("reads the latest tunnel protocol and does not default to TLS", () => {
    const text = ["tunnel protocol TLS", "Universal Tunnel selected"].join("\n");
    expect(latestTunnel(text)?.protocol).toBe("MASQUE");
    expect(latestTunnel("smeTunnelType TLS only")).toBeNull();
  });

  it("reads ZCC 4.8 zpnTunProto and ZApp Status protocol lines", () => {
    const older = "zpnTunProto = TLS;\nother noise";
    expect(latestTunnel(older)?.protocol).toBe("TLS");
    const status =
      "DBG ZApp Status: getZpnProxyState:TUNNEL_FORWARDING getZpnAuthState:AUTHENTICATED broker:137.31.161.250 protocol:TLS type:User Tunnel";
    expect(latestTunnel(status)?.protocol).toBe("TLS");
    const later = [status, "zpnTunProto = DTLS;"].join("\n");
    expect(latestTunnel(later)?.protocol).toBe("DTLS");
  });

  it("classifies broker addresses", () => {
    const text = [
      "connectZpnSocketImpl: broker [Host:10.20.0.5]",
      "Any Broker ips: 170.85.1.2, 100.64.0.8",
      "Broker IP: any.broker.zpatwo.net",
    ].join("\n");
    const brokers = brokersFromLogs(text);
    expect(brokers.map((broker) => brokerLabel(broker.kind))).toEqual([
      "Private Service Edge",
      "public broker",
      "Zscaler carrier",
      "public broker",
    ]);
  });

  it("reads ZCC 4.8 brokerIp and ZApp Status broker lines as public brokers", () => {
    const text = [
      "DBG ZpnBrokerConn:0: socketreadcallback brokerIp: [137.31.161.250]",
      'brokerip = "137.31.161.250";',
      "DBG ZApp Status: AUTHENTICATED broker:137.31.161.250 protocol:TLS type:User Tunnel",
    ].join("\n");
    const brokers = brokersFromLogs(text);
    expect(brokers).toHaveLength(1);
    expect(brokers[0]?.value).toBe("137.31.161.250");
    expect(brokerLabel(brokers[0]!.kind)).toBe("public broker");
  });

  it("flags handshake failures", () => {
    const issues = issuesFromLogs("2026-01-01 handshake fail on zpa tunnel");
    expect(issues[0]?.severity).toBe("fail");
  });
});
