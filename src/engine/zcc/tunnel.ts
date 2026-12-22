export type TunnelProtocol = "TLS" | "DTLS" | "MASQUE";

export interface TunnelMatch {
  protocol: TunnelProtocol;
  line: string;
}

const PATTERNS: { protocol: TunnelProtocol; pattern: RegExp }[] = [
  { protocol: "MASQUE", pattern: /\bMASQUE\b/i },
  { protocol: "MASQUE", pattern: /Universal Tunnel/i },
  { protocol: "DTLS", pattern: /\bDTLS\b/i },
  // ZCC 4.8+ status / config dumps
  { protocol: "TLS", pattern: /\bzpnTunProto\s*=\s*TLS\b/i },
  { protocol: "DTLS", pattern: /\bzpnTunProto\s*=\s*DTLS\b/i },
  { protocol: "MASQUE", pattern: /\bzpnTunProto\s*=\s*MASQUE\b/i },
  { protocol: "TLS", pattern: /\bprotocol\s*:\s*TLS\b/i },
  { protocol: "DTLS", pattern: /\bprotocol\s*:\s*DTLS\b/i },
  { protocol: "MASQUE", pattern: /\bprotocol\s*:\s*MASQUE\b/i },
  // Older log wording
  { protocol: "TLS", pattern: /zpa[\w\s.-]{0,24}tunnel[\w\s.-]{0,24}\bTLS\b/i },
  { protocol: "TLS", pattern: /tunnel protocol[^\n]{0,40}\bTLS\b/i },
  { protocol: "TLS", pattern: /zpn[\w\s.-]{0,16}protocol[^\n]{0,24}\bTLS\b/i },
];

/** Latest explicit ZPA tunnel protocol in the log text. No match is null, not TLS. */
export function latestTunnel(text: string): TunnelMatch | null {
  const lines = text.split(/\r?\n/);
  let found: TunnelMatch | null = null;
  for (const line of lines) {
    if (/smeTunnelType/i.test(line)) {
      continue;
    }
    for (const candidate of PATTERNS) {
      if (candidate.pattern.test(line)) {
        found = { protocol: candidate.protocol, line: line.trim().slice(0, 240) };
        break;
      }
    }
  }
  return found;
}
