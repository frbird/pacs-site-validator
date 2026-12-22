export interface SegmentView {
  id: string;
  name: string;
  domains: string[];
  serverGroupIds: string[];
  connectorGroupIds: string[];
}

export interface GroupView {
  id: string;
  name: string;
  connectorCount: number;
}

export interface GroupAssessment {
  id: string;
  name: string;
  dedicated: boolean;
  connectorCount: number;
  otherSegmentNames: string[];
}

export function domainMatches(domain: string, fqdn: string): boolean {
  const left = domain.trim().toLowerCase().replace(/^\*\./, "");
  const right = fqdn.trim().toLowerCase();
  return left === right || right.endsWith(`.${left}`) || left.endsWith(`.${right}`);
}

export function segmentIsPacs(segment: SegmentView, fqdns: string[]): boolean {
  return segment.domains.some((domain) => fqdns.some((fqdn) => domainMatches(domain, fqdn)));
}

export function assessGroups(
  segments: SegmentView[],
  groups: GroupView[],
  fqdns: string[],
): GroupAssessment[] {
  const pacs = segments.filter((segment) => segmentIsPacs(segment, fqdns));
  const groupIds = new Set(pacs.flatMap((segment) => segment.connectorGroupIds));
  const assessments: GroupAssessment[] = [];
  for (const groupId of groupIds) {
    const users = segments.filter((segment) => segment.connectorGroupIds.includes(groupId));
    const others = users.filter((segment) => !segmentIsPacs(segment, fqdns));
    const known = groups.find((group) => group.id === groupId);
    assessments.push({
      id: groupId,
      name: known?.name ?? groupId,
      dedicated: others.length === 0,
      connectorCount: known?.connectorCount ?? 0,
      otherSegmentNames: others.map((segment) => segment.name),
    });
  }
  return assessments;
}
