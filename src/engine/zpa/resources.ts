import type { CheckStatus } from "../types";
import type { ConnectorView } from "./normalize";

export interface ResourceAssessment {
  status: CheckStatus;
  summary: string;
  evidence: string[];
}

function isOnline(connector: ConnectorView): boolean {
  if (!connector.enabled) {
    return false;
  }
  const status = connector.status.toUpperCase();
  return status.includes("AUTHENTICATED") || status === "ONLINE" || status === "ACTIVE";
}

/**
 * Score the live App Connectors returned by ZPA for the PACS groups.
 * ZPA OneAPI does not expose allocated vCPU or RAM, so size is not scored.
 */
export function assessConnectorResources(connectors: ConnectorView[]): ResourceAssessment {
  const evidence = connectors.map(
    (connector) =>
      `${connector.name} enabled=${connector.enabled} status=${connector.status || "n/a"} platform=${connector.platform || "n/a"} version=${connector.version || "n/a"} private=${connector.privateIp || "n/a"} public=${connector.publicIp || "n/a"}`,
  );

  if (connectors.length === 0) {
    return {
      status: "unknown",
      summary:
        "No App Connectors were returned by ZPA for the PACS connector group(s). Allocated vCPU/RAM also cannot be read from the ZPA API.",
      evidence,
    };
  }

  const online = connectors.filter(isOnline);
  const offline = connectors.length - online.length;
  let status: CheckStatus = "pass";
  let health: string;
  if (online.length === 0) {
    status = "fail";
    health = `None of the ${connectors.length} ZPA App Connector(s) are enabled and authenticated.`;
  } else if (offline > 0) {
    status = "warn";
    health = `${online.length} of ${connectors.length} ZPA App Connector(s) are enabled and authenticated; ${offline} are not.`;
  } else {
    health = `All ${connectors.length} ZPA App Connector(s) are enabled and authenticated.`;
  }

  return {
    status,
    summary: `${health} Allocated vCPU/RAM is not exposed by the ZPA API, so the 8 vCPU / 16 GB PACS size guidance cannot be verified here.`,
    evidence,
  };
}
