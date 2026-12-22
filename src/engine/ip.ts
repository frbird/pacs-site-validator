import type { HopClass } from "./types";

export function classifyAddress(raw: string): HopClass {
  const value = raw.trim().replace(/^\[|\]$/g, "");
  if (!value) {
    return "unknown";
  }
  if (value.includes(":")) {
    const head = value.toLowerCase();
    if (head.startsWith("fc") || head.startsWith("fd")) {
      return "internal";
    }
    return "internet";
  }
  const parts = value.split(".");
  if (parts.length !== 4) {
    return "unknown";
  }
  const octets = parts.map((part) => Number(part));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return "unknown";
  }
  const [a, b] = octets as [number, number, number, number];
  if (a === 10) {
    return "internal";
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return "internal";
  }
  if (a === 192 && b === 168) {
    return "internal";
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return "zscaler";
  }
  if (a === 0 || a === 127 || a >= 224) {
    return "unknown";
  }
  if (a === 169 && b === 254) {
    return "unknown";
  }
  return "internet";
}

export function sameAddress(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}
