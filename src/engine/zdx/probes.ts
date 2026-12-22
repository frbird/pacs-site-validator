/** ZDX cloud-path / web probe destination learned from local ZCC UPM logs. */
export interface ZdxProbeEndpoint {
  appId: string;
  probeId: string;
  host: string;
  port: number;
  appName: string;
}

function stripUrlHost(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0]
      ?.split(":")[0] ?? ""
  );
}

/** Exact host or ZDX/ZPA-style wildcard (*.example.com). */
export function hostMatches(pattern: string, fqdn: string): boolean {
  const want = stripUrlHost(fqdn);
  const got = stripUrlHost(pattern);
  if (!want || !got) {
    return false;
  }
  if (got === want) {
    return true;
  }
  if (got.startsWith("*.")) {
    const suffix = got.slice(1);
    return want.endsWith(suffix) && want.length > suffix.length;
  }
  return false;
}

function keyOf(endpoint: ZdxProbeEndpoint): string {
  return `${endpoint.appId}|${endpoint.probeId}|${endpoint.host}|${endpoint.port}`;
}

function remember(found: Map<string, ZdxProbeEndpoint>, endpoint: ZdxProbeEndpoint): void {
  const key = keyOf(endpoint);
  const existing = found.get(key);
  if (!existing || (!existing.appName && endpoint.appName)) {
    found.set(key, endpoint);
  }
}

/**
 * Parse ZCC UPM traceroute / webload logs for probe destinations.
 * ZDX OneAPI app list does not return configured host/port; the client does.
 */
export function probeEndpointsFromLog(logText: string): ZdxProbeEndpoint[] {
  const found = new Map<string, ZdxProbeEndpoint>();

  for (const line of logText.split(/\r?\n/)) {
    if (!line.includes("tcpPort=") || !line.includes("appid=") || !line.includes("domain=")) {
      continue;
    }
    const host = stripUrlHost(/(?:^|\s)domain=(\S+)/.exec(line)?.[1] ?? "");
    const appId = /\bappid=(\d+)/.exec(line)?.[1] ?? "";
    const probeId = /\bmonid=(\d+)/.exec(line)?.[1] ?? "";
    const port = Number(/\btcpPort=(\d+)/.exec(line)?.[1]);
    const appName = /\bapp=(.+?)\s+appid=/.exec(line)?.[1]?.trim() ?? "";
    if (!host || !appId || !probeId || !Number.isFinite(port) || port <= 0) {
      continue;
    }
    remember(found, { appId, probeId, host, port, appName });
  }

  // Embedded JSON config blocks from traceroute status dumps (field order varies).
  for (const block of logText.matchAll(/"config"\s*:\s*\{([^{}]{20,1200})\}/g)) {
    const body = block[1] ?? "";
    const appId = /"app_id"\s*:\s*(\d+)/.exec(body)?.[1];
    const probeId = /"mon_id"\s*:\s*(\d+)/.exec(body)?.[1];
    const host = stripUrlHost(/"domain"\s*:\s*"([^"]+)"/.exec(body)?.[1] ?? "");
    const port = Number(/"tcp_port"\s*:\s*(\d+)/.exec(body)?.[1]);
    const appName = /"app_name"\s*:\s*"([^"]+)"/.exec(body)?.[1] ?? "";
    if (!host || !appId || !probeId || !Number.isFinite(port) || port <= 0) {
      continue;
    }
    remember(found, { appId, probeId, host, port, appName });
  }

  return [...found.values()];
}

/** Match PACS target host:port to a local ZDX probe destination (no name matching). */
export function matchProbeEndpoint(
  endpoints: ZdxProbeEndpoint[],
  fqdn: string,
  port: number,
): ZdxProbeEndpoint | null {
  const wantPort = Number(port);
  if (!Number.isFinite(wantPort) || wantPort <= 0) {
    return null;
  }
  return (
    endpoints.find((endpoint) => hostMatches(endpoint.host, fqdn) && endpoint.port === wantPort) ?? null
  );
}
