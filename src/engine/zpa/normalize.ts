import type { GroupView, SegmentView } from "./dedicated";

export interface ConnectorView {
  id: string;
  name: string;
  groupId: string;
  platform: string;
  version: string;
  status: string;
  enabled: boolean;
  privateIp: string;
  publicIp: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function unwrap(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  const record = asRecord(payload);
  if (!record) {
    return [];
  }
  for (const key of ["list", "items", "records"]) {
    if (Array.isArray(record[key])) {
      return record[key] as unknown[];
    }
  }
  return [payload];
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

function domainsOf(record: Record<string, unknown>): string[] {
  const domains: string[] = [];
  for (const key of ["domainNames", "domain_names", "domains"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      for (const entry of value) {
        const domain = text(entry);
        if (domain) {
          domains.push(domain);
        }
      }
    }
  }
  return domains;
}

function idsFrom(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids: string[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    const id = record ? text(record.id) : text(entry);
    if (id) {
      ids.push(id);
    }
  }
  return ids;
}

export function segmentsFromPayload(payload: unknown): SegmentView[] {
  const segments: SegmentView[] = [];
  for (const item of unwrap(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id);
    if (!id) {
      continue;
    }
    segments.push({
      id,
      name: text(record.name) || id,
      domains: domainsOf(record),
      serverGroupIds: idsFrom(record.serverGroups ?? record.server_groups),
      connectorGroupIds: idsFrom(record.appConnectorGroups ?? record.app_connector_groups),
    });
  }
  return segments;
}

/** Server-group payload contributes connector group ids keyed by server group id. */
export function connectorGroupsByServerGroup(payload: unknown): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const item of unwrap(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id);
    if (!id) {
      continue;
    }
    map.set(id, idsFrom(record.appConnectorGroups ?? record.app_connector_groups));
  }
  return map;
}

export function applyServerGroups(segments: SegmentView[], serverGroups: Map<string, string[]>): SegmentView[] {
  return segments.map((segment) => {
    const fromServers = segment.serverGroupIds.flatMap((id) => serverGroups.get(id) ?? []);
    return {
      ...segment,
      connectorGroupIds: [...new Set([...segment.connectorGroupIds, ...fromServers])],
    };
  });
}

export function groupsFromConnectors(connectors: ConnectorView[]): GroupView[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const connector of connectors) {
    if (!connector.groupId) {
      continue;
    }
    const current = counts.get(connector.groupId) ?? { name: connector.groupId, count: 0 };
    current.count += 1;
    counts.set(connector.groupId, current);
  }
  return [...counts.entries()].map(([id, value]) => ({
    id,
    name: value.name,
    connectorCount: value.count,
  }));
}

export function connectorsFromPayload(payload: unknown): ConnectorView[] {
  const rows: ConnectorView[] = [];
  for (const item of unwrap(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id);
    if (!id) {
      continue;
    }
    const enabledValue = record.enabled;
    rows.push({
      id,
      name: text(record.name) || id,
      groupId: text(record.appConnectorGroupId ?? record.app_connector_group_id ?? record.groupId),
      platform: text(record.platform ?? record.runtimeOS ?? record.runtime_os),
      version: text(record.currentVersion ?? record.current_version ?? record.expectedVersion),
      status: text(record.controlChannelStatus ?? record.control_channel_status ?? record.status),
      enabled: enabledValue === false || enabledValue === "false" ? false : true,
      privateIp: text(record.privateIp ?? record.private_ip),
      publicIp: text(record.publicIp ?? record.public_ip),
      cpuPercent: numberish(record.cpuUtilization ?? record.cpu_utilization ?? record.cpu),
      memoryPercent: numberish(record.memoryUtilization ?? record.mem_utilization ?? record.memoryUtilizationPct ?? record.memory),
    });
  }
  return rows;
}

export function nameGroups(groups: GroupView[], payload: unknown): GroupView[] {
  const names = new Map<string, string>();
  for (const item of unwrap(payload)) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = text(record.id);
    const name = text(record.name);
    if (id && name) {
      names.set(id, name);
    }
  }
  return groups.map((group) => ({ ...group, name: names.get(group.id) ?? group.name }));
}
