/** Numbers from pacs/pacs_thresholds.json and pacs/content/guidelines.md. */
export const THRESHOLDS = {
  floorFailMbps: 150,
  tomoMinMbps: 300,
  targetMbps: 500,
  rttLimitMs: 45,
  rttInvestigateMs: 35,
  connectorMinCount: 3,
  connectorVcpu: 8,
  connectorMemoryGb: 16,
  iperfVersion: "3.21",
  iperfSeconds: 60,
  iperfOmitSeconds: 3,
  iperfStreams: 1,
  iperfWindow: "8M",
  iperfDefaultPort: 5201,
  latencySamples: 10,
} as const;
