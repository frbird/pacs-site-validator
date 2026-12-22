import type { RawHop } from "./path";
import { hostMatches } from "./probes";

export interface DeviceRow {
  id: string;
  hostname: string;
  /** ZDX hardware.hw_serial (SHA-256 hex of the local serial when present). */
  serial?: string;
}

export type DeviceMatchKind = "serial" | "hostname";

export interface ResolvedDevice {
  device: DeviceRow;
  match: DeviceMatchKind;
}

export interface AppEndpoint {
  host: string;
  /** Null when the API/log only gave a host (treat as any port). */
  port: number | null;
}

export interface AppRow {
  id: string;
  name: string;
  /** Destinations this app probes (host and optional port). */
  endpoints: AppEndpoint[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function unwrapList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  const record = asRecord(payload);
  if (!record) {
    return [];
  }
  for (const key of ["list", "items", "records", "devices", "apps", "probes"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value;
    }
  }
  return [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function numberish(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

export function devicesFromPayload(payload: unknown): DeviceRow[] {
  const rows: DeviceRow[] = [];
  for (const item of unwrapList(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id ?? record.device_id ?? record.deviceId);
    const hostname = text(record.name ?? record.hostname ?? record.device_name);
    if (id) {
      rows.push({ id, hostname });
    }
  }
  return rows;
}

export function matchDevice(devices: DeviceRow[], hostname: string): DeviceRow | null {
  const host = hostname.trim().toLowerCase();
  const short = host.split(".")[0] ?? host;
  return (
    devices.find((device) => {
      const name = device.hostname.toLowerCase();
      const nameShort = name.split(".")[0] ?? name;
      return name === host || nameShort === short || name.includes(host) || host.includes(name);
    }) ?? null
  );
}

/** ZDX stores SHA-256(local serial) as hardware.hw_serial. */
export async function hashHardwareSerial(serial: string): Promise<string> {
  const data = new TextEncoder().encode(serial.trim());
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function serialFromDeviceDetail(payload: unknown): string {
  const record = asRecord(payload);
  if (!record) {
    return "";
  }
  const hardware = asRecord(record.hardware);
  return text(hardware?.hw_serial ?? hardware?.hwSerial ?? record.hw_serial);
}

export function nameFromDeviceDetail(payload: unknown): string {
  const record = asRecord(payload);
  return record ? text(record.name ?? record.hostname ?? record.device_name) : "";
}

/**
 * Prefer matching ZDX device detail `hardware.hw_serial` to SHA-256 of the local serial.
 * Fall back to hostname when serial is unavailable or no detail matches.
 */
export async function resolveZdxDevice(
  devices: DeviceRow[],
  options: {
    hostname: string;
    hardwareSerial: string | null;
    getDevice: (deviceId: string) => Promise<unknown>;
  },
): Promise<ResolvedDevice | null> {
  const wantSerial = options.hardwareSerial?.trim()
    ? await hashHardwareSerial(options.hardwareSerial)
    : "";

  if (wantSerial) {
    for (const device of devices) {
      try {
        const detail = await options.getDevice(device.id);
        const serial = serialFromDeviceDetail(detail);
        if (serial && serial.toLowerCase() === wantSerial) {
          const name = nameFromDeviceDetail(detail);
          return {
            device: {
              id: device.id,
              hostname: name || device.hostname,
              serial,
            },
            match: "serial",
          };
        }
      } catch {
        // Keep scanning other listed devices.
      }
    }
  }

  const byHost = matchDevice(devices, options.hostname);
  return byHost ? { device: byHost, match: "hostname" } : null;
}

function endpointFromHostPort(hostRaw: string, portRaw: unknown): AppEndpoint | null {
  const trimmed = hostRaw.trim();
  if (!trimmed) {
    return null;
  }
  let host = trimmed.replace(/^https?:\/\//i, "");
  let port: number | null = numberish(portRaw);
  const hostPort = /^([^:/]+)(?::(\d+))?/.exec(host);
  if (hostPort) {
    host = hostPort[1] ?? host;
    if (port === null && hostPort[2]) {
      port = Number(hostPort[2]);
    }
  }
  host = host.split("/")[0] ?? host;
  if (!host) {
    return null;
  }
  return { host: host.toLowerCase(), port };
}

export function appsFromPayload(payload: unknown): AppRow[] {
  const rows: AppRow[] = [];
  for (const item of unwrapList(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id ?? record.app_id ?? record.appId);
    const name = text(record.name ?? record.app_name);
    const endpoints: AppEndpoint[] = [];
    const seen = new Set<string>();
    const add = (hostRaw: string, portRaw: unknown = null): void => {
      const endpoint = endpointFromHostPort(hostRaw, portRaw);
      if (!endpoint) {
        return;
      }
      const key = `${endpoint.host}|${endpoint.port ?? "*"}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      endpoints.push(endpoint);
    };
    for (const key of ["host", "hostname", "url", "domain"]) {
      add(text(record[key]), record.port ?? record.tcp_port ?? record.tcpPort);
    }
    for (const key of ["hosts", "urls", "domains"]) {
      const value = record[key];
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (typeof entry === "string" || typeof entry === "number") {
            add(text(entry));
            continue;
          }
          const nested = asRecord(entry);
          if (nested) {
            add(text(nested.host ?? nested.hostname ?? nested.url ?? nested.domain), nested.port ?? nested.tcp_port);
          }
        }
      }
    }
    if (id) {
      rows.push({ id, name, endpoints });
    }
  }
  return rows;
}

/** Match only on hostname + port. Never use display names. */
export function matchApplication(apps: AppRow[], fqdn: string, port: number): AppRow | null {
  const wantPort = Number(port);
  if (!Number.isFinite(wantPort) || wantPort <= 0) {
    return null;
  }
  return (
    apps.find((app) =>
      app.endpoints.some((endpoint) => {
        if (!hostMatches(endpoint.host, fqdn)) {
          return false;
        }
        // Port required when the endpoint declares one; host-only rows do not match.
        return endpoint.port !== null && endpoint.port === wantPort;
      }),
    ) ?? null
  );
}

export function probeIds(payload: unknown): string[] {
  const ids: string[] = [];
  for (const item of unwrapList(payload)) {
    if (typeof item === "string") {
      ids.push(item);
      continue;
    }
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id ?? record.probe_id ?? record.cloudpath_probe_id ?? record.cloudpathProbeId);
    if (id) {
      ids.push(id);
    }
  }
  return ids;
}

function hopFromRecord(record: Record<string, unknown>): RawHop | null {
  const address = text(
    record.ip ?? record.addr ?? record.address ?? record.hop_ip ?? record.hopIp ?? record.name,
  );
  const latency = numberish(
    record.latency_avg ?? record.latency_ms ?? record.latency ?? record.avg_lat ?? record.avgLat ?? record.rtt,
  );
  const pktSent = numberish(record.pkt_sent ?? record.pktSent);
  const pktRcvd = numberish(record.pkt_rcvd ?? record.pktRcvd);
  let lossPct = numberish(record.loss_pct ?? record.loss ?? record.packet_loss ?? record.packetLoss);
  if (lossPct === null && pktSent !== null && pktSent > 0 && pktRcvd !== null) {
    lossPct = Math.max(0, ((pktSent - pktRcvd) / pktSent) * 100);
  }
  // Keep unresponsive hops so path length stays honest.
  if (!address && latency === null && lossPct === null) {
    return null;
  }
  return {
    address: address || "*",
    latencyMs: latency !== null && latency >= 0 ? latency : null,
    lossPct,
  };
}

function hopsFromLeg(leg: unknown): RawHop[] {
  const record = asRecord(leg);
  if (!record) {
    return [];
  }
  const nested = record.hops;
  if (!Array.isArray(nested)) {
    return [];
  }
  return nested
    .map((item) => (asRecord(item) ? hopFromRecord(asRecord(item) as Record<string, unknown>) : null))
    .filter((hop): hop is RawHop => hop !== null);
}

/** Flatten one ZDX cloudpath sample (legs client→egress→broker→connector→server). */
function hopsFromCloudpathSample(sample: unknown): RawHop[] {
  const record = asRecord(sample);
  if (!record) {
    return [];
  }
  const legs = record.cloudpath ?? record.cloud_path ?? record.path;
  if (!Array.isArray(legs)) {
    return [];
  }
  const hops: RawHop[] = [];
  for (const leg of legs) {
    hops.push(...hopsFromLeg(leg));
  }
  return hops;
}

export function hopsFromPayload(payload: unknown): RawHop[] {
  // Preferred ZDX shape: [ { timestamp, cloudpath: [ { hops: [...] }, ... ] }, ... ]
  if (Array.isArray(payload) && payload.some((item) => asRecord(item)?.cloudpath || asRecord(item)?.cloud_path)) {
    let best: RawHop[] = [];
    let bestTs = -1;
    for (const item of payload) {
      const record = asRecord(item);
      const hops = hopsFromCloudpathSample(item);
      if (hops.length === 0) {
        continue;
      }
      const ts = numberish(record?.timestamp) ?? 0;
      if (ts >= bestTs) {
        bestTs = ts;
        best = hops;
      }
    }
    if (best.length > 0) {
      return best;
    }
  }

  const direct = unwrapList(payload)
    .map((item) => (asRecord(item) ? hopFromRecord(asRecord(item) as Record<string, unknown>) : null))
    .filter((hop): hop is RawHop => hop !== null);
  if (direct.length > 0) {
    return direct;
  }
  const record = asRecord(payload);
  if (!record) {
    return [];
  }
  const fromSample = hopsFromCloudpathSample(record);
  if (fromSample.length > 0) {
    return fromSample;
  }
  for (const key of ["hops", "cloudpath", "cloud_path", "path", "traces"]) {
    const nested = record[key];
    const hops = hopsFromPayload(nested);
    if (hops.length > 0) {
      return hops;
    }
  }
  return [];
}

/** Latest numeric sample from a ZDX metric payload, if the shape is recognizable. */
export function latestMetricMs(payload: unknown): number | null {
  const values: number[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        walk(entry);
      }
      return;
    }
    const record = asRecord(value);
    if (!record) {
      return;
    }
    const point = numberish(record.value ?? record.metric ?? record.latency ?? record.pft);
    if (point !== null && point >= 0 && point < 60_000) {
      values.push(point);
    }
    for (const nested of Object.values(record)) {
      if (nested && typeof nested === "object") {
        walk(nested);
      }
    }
  };
  walk(payload);
  return values.length > 0 ? (values[values.length - 1] ?? null) : null;
}
