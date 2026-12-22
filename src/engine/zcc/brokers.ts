import { classifyAddress } from "../ip";
import type { HopClass } from "../types";

export interface BrokerSighting {
  value: string;
  kind: HopClass | "public-discovery";
  line: string;
}

const HOST = /connectZpnSocketImpl:\s*broker\s*\[Host:([^\]]+)\]/i;
const ANY = /Any Broker ips:\s*([^\n]+)/i;
const IP = /Broker IP:\s*(\S+)/i;
/** ZCC 4.8 ZSATunnel: brokerIp: [x.x.x.x] */
const BROKER_IP_BRACKET = /brokerIp:\s*\[([^\]]+)\]/i;
/** Config dump: brokerip = "x.x.x.x"; */
const BROKER_IP_ASSIGN = /brokerip\s*=\s*"([^"]+)"/i;
/** ZApp Status: ... broker:137.31.161.250 protocol:TLS ... */
const BROKER_STATUS = /\bbroker:(\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]+\]|[A-Za-z0-9._-]+\.[A-Za-z]{2,})/i;

export function brokersFromLogs(text: string): BrokerSighting[] {
  const seen = new Set<string>();
  const found: BrokerSighting[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const captures: string[] = [];
    const host = HOST.exec(trimmed);
    if (host?.[1]) {
      captures.push(host[1].trim());
    }
    const any = ANY.exec(trimmed);
    if (any?.[1]) {
      for (const part of any[1].split(/[\s,;]+/)) {
        if (part) {
          captures.push(part);
        }
      }
    }
    const ip = IP.exec(trimmed);
    if (ip?.[1] && ip[1] !== ":") {
      captures.push(ip[1]);
    }
    const bracket = BROKER_IP_BRACKET.exec(trimmed);
    if (bracket?.[1]) {
      captures.push(bracket[1].trim());
    }
    const assigned = BROKER_IP_ASSIGN.exec(trimmed);
    if (assigned?.[1]) {
      captures.push(assigned[1].trim());
    }
    const status = BROKER_STATUS.exec(trimmed);
    if (status?.[1]) {
      captures.push(status[1].replace(/^\[|\]$/g, "").trim());
    }
    for (const value of captures) {
      const key = value.toLowerCase();
      if (!value || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const discovery = /broker\.zpatwo\.net/i.test(value);
      found.push({
        value,
        kind: discovery ? "public-discovery" : classifyAddress(value),
        line: trimmed.slice(0, 240),
      });
    }
  }
  return found;
}

export function brokerLabel(kind: BrokerSighting["kind"]): string {
  if (kind === "internal") {
    return "Private Service Edge";
  }
  if (kind === "public-discovery" || kind === "internet") {
    return "public broker";
  }
  if (kind === "zscaler") {
    return "Zscaler carrier";
  }
  return "unclassified";
}
