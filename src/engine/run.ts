import {
  iperfArgs,
  iperfFailureDetail,
  isTransientIperfError,
  parseIperfJson,
  scoreThroughput,
} from "./iperf/parse";
import { planIperf } from "./iperf/version";
import type { RunIo } from "./io";
import { invokeErrorMessage } from "./errors";
import { scoreLatency } from "./latency";
import { median, percentile } from "./stats";
import { THRESHOLDS } from "./thresholds";
import { brokerLabel, brokersFromLogs } from "./zcc/brokers";
import { issuesFromLogs } from "./zcc/logs";
import { latestTunnel } from "./zcc/tunnel";
import { classifyZdxApiError } from "./zdx/errors";
import {
  appsFromPayload,
  devicesFromPayload,
  hopsFromPayload,
  latestMetricMs,
  matchApplication,
  probeIds,
  resolveZdxDevice,
} from "./zdx/normalize";
import { matchProbeEndpoint, probeEndpointsFromLog } from "./zdx/probes";
import { analyzePath } from "./zdx/path";
import { assessGroups } from "./zpa/dedicated";
import {
  applyServerGroups,
  connectorGroupsByServerGroup,
  connectorsFromPayload,
  groupsFromConnectors,
  nameGroups,
  segmentsFromPayload,
} from "./zpa/normalize";
import { assessConnectorResources } from "./zpa/resources";
import { check, overallStatus, type CheckResult, type PathView, type RunInput, type SiteReport } from "./types";

function hasApiCredentials(input: RunInput): boolean {
  return Boolean(input.vanityDomain.trim() && input.clientId.trim() && input.clientSecret.trim());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function endpointKey(host: string, port: number): string {
  return `${host.trim().toLowerCase()}:${port}`;
}

/**
 * Run iperf before bare TCP latency probes hit the same host:port.
 * iperf3 accepts one client; rapid connect/close RTT samples wedge the control channel.
 */
async function runIperfCheck(input: RunInput, io: RunIo): Promise<CheckResult> {
  if (!input.iperfEnabled || !input.iperfHost.trim()) {
    return check("iperf", "iperf3 download", "skipped", "The optional throughput test was left off.");
  }
  const iperfPlan = planIperf(io.iperfVersionOutput);
  let binary: string | null = null;
  const evidence = [
    `found=${iperfPlan.presence}`,
    `version=${iperfPlan.foundVersion ?? "none"}`,
    `use_bundled=${iperfPlan.useStaged}`,
    `target=${input.iperfHost.trim()}:${input.iperfPort}`,
  ];
  try {
    if (iperfPlan.useStaged) {
      binary = await io.stageIperf();
      evidence.push(`binary=${binary}`);
    } else {
      evidence.push("binary=PATH");
    }
    const args = iperfArgs(input.iperfHost.trim(), input.iperfPort);
    evidence.push(`args=${args.join(" ")}`);

    const maxAttempts = 3;
    let lastDetail = "no iperf output";
    let lastCode = 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const ran = await io.runIperf(binary ?? "", args);
      lastCode = ran.code;
      const metrics = parseIperfJson(ran.stdout);
      if (metrics.mbps !== null) {
        evidence.push(`exit=${ran.code}`);
        if (attempt > 1) {
          evidence.push(`attempts=${attempt}`);
        }
        const scored = scoreThroughput(metrics.mbps);
        const status =
          scored.status === "fail" ? "fail" : metrics.serverVersion ? scored.status : scored.status === "pass" ? "warn" : scored.status;
        const summary = metrics.serverVersion
          ? scored.summary
          : `${scored.summary} Server version was not returned.`;
        if (metrics.retransmits !== null) {
          evidence.push(`retransmits=${metrics.retransmits}`);
        }
        if (metrics.serverVersion) {
          evidence.push(`server=${metrics.serverVersion}`);
        }
        return check("iperf", "iperf3 download", status, summary, evidence);
      }
      lastDetail = iperfFailureDetail(ran.stdout, ran.stderr);
      evidence.push(`attempt_${attempt}=${lastDetail}`);
      if (attempt < maxAttempts && isTransientIperfError(lastDetail)) {
        await sleep(2500);
        continue;
      }
      break;
    }
    evidence.push(`exit=${lastCode}`);
    return check(
      "iperf",
      "iperf3 download",
      "fail",
      `iperf3 did not return receiver throughput (exit ${lastCode}): ${lastDetail}`,
      [...evidence, lastDetail],
    );
  } catch (error) {
    const message = invokeErrorMessage(error, "iperf3 failed");
    return check("iperf", "iperf3 download", "fail", message, evidence);
  } finally {
    if (iperfPlan.finish === "remove-staged") {
      await io.removeStagedIperf();
    }
  }
}

export async function runValidation(input: RunInput, io: RunIo, now = new Date()): Promise<SiteReport> {
  const checks: CheckResult[] = [];
  const paths: PathView[] = [];
  const targets = input.targets.filter((target) => target.fqdn.trim());

  checks.push(
    io.zccVersion
      ? check("zcc-version", "Installed ZCC version", "pass", `ZCC ${io.zccVersion} is installed.`, [
          `os=${io.os}`,
          `hostname=${io.hostname}`,
        ])
      : check("zcc-version", "Installed ZCC version", "fail", "Zscaler Client Connector was not found on this machine."),
  );

  const tunnel = latestTunnel(io.logText);
  checks.push(
    tunnel
      ? check("zcc-tunnel", "ZPA tunnel type", "pass", `Latest ZPA tunnel protocol is ${tunnel.protocol}.`, [tunnel.line])
      : check(
          "zcc-tunnel",
          "ZPA tunnel type",
          io.logText.trim() ? "unknown" : "unknown",
          io.logText.trim()
            ? "No TLS, DTLS, or MASQUE tunnel line in the scanned ZCC logs."
            : "No recent ZCC logs were available to read the tunnel type.",
        ),
  );

  const issues = io.logText.trim() ? issuesFromLogs(io.logText) : [];
  if (!io.logText.trim()) {
    checks.push(check("zcc-logs", "ZCC log issues", "unknown", "No recent ZCC logs were available."));
  } else if (issues.length === 0) {
    checks.push(check("zcc-logs", "ZCC log issues", "pass", "No handshake, broker, or tunnel-service failures in the scanned logs."));
  } else {
    const status = issues.some((issue) => issue.severity === "fail") ? "fail" : "warn";
    checks.push(
      check(
        "zcc-logs",
        "ZCC log issues",
        status,
        issues.map((issue) => issue.summary).join("; "),
        issues.map((issue) => issue.line),
      ),
    );
  }

  const brokers = brokersFromLogs(io.logText);
  if (!io.logText.trim()) {
    checks.push(check("zcc-brokers", "ZPA brokers in use", "unknown", "No recent ZCC logs were available."));
  } else if (brokers.length === 0) {
    checks.push(check("zcc-brokers", "ZPA brokers in use", "unknown", "No broker dial or broker IP line in the scanned logs."));
  } else {
    checks.push(
      check(
        "zcc-brokers",
        "ZPA brokers in use",
        "pass",
        brokers.map((broker) => `${broker.value} (${brokerLabel(broker.kind)})`).join("; "),
        brokers.map((broker) => broker.line),
      ),
    );
  }

  const creds = hasApiCredentials(input);
  let deviceId: string | null = null;
  let zdxReady = false;
  let zdxSkipReason = "ZDX path data was not available.";
  if (!creds || !io.api) {
    zdxSkipReason = "OneAPI credentials were not entered.";
    checks.push(
      check(
        "zdx-enabled",
        "ZDX enabled",
        "skipped",
        io.zdxProcessRunning
          ? "A ZDX process is running. The tenant was not checked because OneAPI credentials were not entered."
          : "No local ZDX process was found, and OneAPI credentials were not entered.",
        io.zdxProcessRunning ? ["local process: running"] : ["local process: not running"],
      ),
    );
    checks.push(check("zdx-monitor", "ZDX monitors the PACS applications", "skipped", "OneAPI credentials were not entered."));
  } else {
    try {
      const devices = devicesFromPayload(await io.api.listDevices());
      const resolved = await resolveZdxDevice(devices, {
        hostname: io.hostname,
        hardwareSerial: io.hardwareSerial,
        getDevice: (id) => io.api!.getDevice(id),
      });
      if (!resolved) {
        zdxSkipReason = "This machine is not a ZDX device.";
        const evidence = [
          io.zdxProcessRunning ? "local process: running" : "local process: not running",
          `hostname=${io.hostname}`,
        ];
        if (io.hardwareSerial?.trim()) {
          evidence.push("matched_by=none (serial + hostname)");
        }
        checks.push(
          check(
            "zdx-enabled",
            "ZDX enabled",
            "fail",
            io.hardwareSerial?.trim()
              ? `ZDX did not list a device for this machine's hardware serial or hostname (${io.hostname}).`
              : `ZDX did not list a device named ${io.hostname}.`,
            evidence,
          ),
        );
        checks.push(check("zdx-monitor", "ZDX monitors the PACS applications", "skipped", zdxSkipReason));
      } else {
        const { device, match } = resolved;
        deviceId = device.id;
        zdxReady = true;
        const label = device.hostname || device.id;
        checks.push(
          check(
            "zdx-enabled",
            "ZDX enabled",
            "pass",
            match === "serial"
              ? `ZDX lists this machine by hardware serial (${label}).`
              : `ZDX lists this machine as ${label}.`,
            [
              `device_id=${device.id}`,
              `matched_by=${match}`,
              io.zdxProcessRunning ? "local process: running" : "local process: not running",
            ],
          ),
        );
      }
    } catch (error) {
      const classified = classifyZdxApiError(error);
      zdxSkipReason = classified.skipReason;
      const evidence = [
        ...classified.evidence,
        io.zdxProcessRunning ? "local process: running" : "local process: not running",
      ];
      checks.push(check("zdx-enabled", "ZDX enabled", classified.status, classified.summary, evidence));
      checks.push(check("zdx-monitor", "ZDX monitors the PACS applications", "skipped", classified.skipReason));
    }
  }

  const probeByTarget = new Map<string, { appId: string; probeId: string }>();
  if (zdxReady && io.api && deviceId) {
    try {
      const apps = appsFromPayload(await io.api.listApplications());
      const localProbes = probeEndpointsFromLog(`${io.zdxProbeLog ?? ""}\n${io.logText}`);
      const missing: string[] = [];
      const evidence: string[] = [];
      // Cache by host:port so shared lab FQDNs reuse the same probe without name matching.
      const resolvedByTarget = new Map<string, { appId: string; probeId: string; label: string }>();
      for (const target of targets) {
        const cacheKey = `${target.fqdn.trim().toLowerCase()}:${target.port}`;
        const cached = resolvedByTarget.get(cacheKey);
        if (cached) {
          probeByTarget.set(target.fqdn, { appId: cached.appId, probeId: cached.probeId });
          evidence.push(`${target.name || target.fqdn}: reused ${cached.label}`);
          continue;
        }

        const local = matchProbeEndpoint(localProbes, target.fqdn, target.port);
        if (local) {
          const label = `${local.host}:${local.port} → app ${local.appId}${local.appName ? ` (${local.appName})` : ""}, probe ${local.probeId}`;
          resolvedByTarget.set(cacheKey, { appId: local.appId, probeId: local.probeId, label });
          probeByTarget.set(target.fqdn, { appId: local.appId, probeId: local.probeId });
          evidence.push(`${target.fqdn}:${target.port}: ${label}`);
          continue;
        }

        const app = matchApplication(apps, target.fqdn, target.port);
        if (!app) {
          missing.push(`${target.name || target.fqdn}: no ZDX probe for ${target.fqdn}:${target.port}`);
          continue;
        }
        const probes = probeIds(await io.api.listCloudPathProbes(deviceId, app.id));
        const probeId = probes[0];
        if (!probeId) {
          missing.push(
            `${target.name || target.fqdn}: ZDX app ${app.id} matches ${target.fqdn}:${target.port} but has no cloud path probe`,
          );
          continue;
        }
        const label = `${target.fqdn}:${target.port} → app ${app.id}, probe ${probeId}`;
        resolvedByTarget.set(cacheKey, { appId: app.id, probeId, label });
        probeByTarget.set(target.fqdn, { appId: app.id, probeId });
        evidence.push(label);
      }
      checks.push(
        missing.length === 0 && targets.length > 0
          ? check("zdx-monitor", "ZDX monitors the PACS applications", "pass", "Each PACS target has a cloud path probe.", evidence)
          : check(
              "zdx-monitor",
              "ZDX monitors the PACS applications",
              targets.length === 0 ? "unknown" : "fail",
              targets.length === 0 ? "No PACS targets were entered." : missing.join("; "),
              evidence,
            ),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "ZDX application lookup failed";
      checks.push(check("zdx-monitor", "ZDX monitors the PACS applications", "fail", message));
    }
  }

  let connectorAddresses: string[] = [];
  const customerReady = Boolean(creds && input.customerId.trim() && io.api);
  let zpaError: string | null = null;
  let zpaSegments: ReturnType<typeof applyServerGroups> = [];
  let zpaConnectors: ReturnType<typeof connectorsFromPayload> = [];
  let zpaGroups: ReturnType<typeof groupsFromConnectors> = [];
  if (customerReady && io.api) {
    try {
      const collected = [];
      for (const target of targets) {
        collected.push(...segmentsFromPayload(await io.api.listApplicationSegments(target.fqdn)));
      }
      const byId = new Map(collected.map((segment) => [segment.id, segment]));
      const serverMap = connectorGroupsByServerGroup([]);
      for (const segment of byId.values()) {
        for (const serverGroupId of segment.serverGroupIds) {
          if (serverMap.has(serverGroupId)) {
            continue;
          }
          try {
            const payload = await io.api.getServerGroup(serverGroupId);
            for (const [id, groups] of connectorGroupsByServerGroup(payload)) {
              serverMap.set(id, groups);
            }
          } catch {
            serverMap.set(serverGroupId, []);
          }
        }
      }
      zpaSegments = applyServerGroups([...byId.values()], serverMap);
      zpaConnectors = connectorsFromPayload(await io.api.listConnectors());
      zpaGroups = nameGroups(groupsFromConnectors(zpaConnectors), await io.api.listConnectorGroups());
      connectorAddresses = zpaConnectors.flatMap((connector) => [connector.privateIp, connector.publicIp].filter(Boolean));
    } catch (error) {
      zpaError = error instanceof Error ? error.message : "ZPA request failed";
    }
  }

  // iperf3 is single-client: run it before latency TCP connect storms on the same port.
  const iperfCheck = await runIperfCheck(input, io);

  const rttByEndpoint = new Map<string, number[]>();
  for (const target of targets) {
    const key = endpointKey(target.fqdn, target.port);
    let samples = rttByEndpoint.get(key);
    if (!samples) {
      samples = await io.tcpRtt(target.fqdn, target.port);
      rttByEndpoint.set(key, samples);
    }
    const mid = median(samples);
    const p95 = percentile(samples, 95);
    if (mid === null) {
      checks.push(
        check("latency", `Latency to ${target.name || target.fqdn}`, "fail", `No TCP connect samples to ${target.fqdn}:${target.port}.`),
      );
    } else {
      const scored = scoreLatency(mid);
      const evidence = [`samples=${samples.length}`, `p95=${p95?.toFixed(1) ?? "n/a"} ms`];
      const probed = probeByTarget.get(target.fqdn);
      if (probed && io.api) {
        try {
          const metric = latestMetricMs(await io.api.getApplicationMetric(probed.appId));
          if (metric !== null) {
            evidence.push(`zdx_metric=${metric.toFixed(1)} ms`);
          }
        } catch {
          evidence.push("zdx_metric=unavailable");
        }
      }
      checks.push(check("latency", `Latency to ${target.name || target.fqdn}`, scored.status, scored.summary, evidence));
    }

    const probed = probeByTarget.get(target.fqdn);
    if (!zdxReady) {
      checks.push(check("path", `Path to ${target.name || target.fqdn}`, "skipped", zdxSkipReason));
      checks.push(check("ac-edge", `App Connector edge hops for ${target.name || target.fqdn}`, "skipped", zdxSkipReason));
      continue;
    }
    if (!probed || !io.api || !deviceId) {
      checks.push(check("path", `Path to ${target.name || target.fqdn}`, "skipped", "No cloud path probe for this target."));
      checks.push(check("ac-edge", `App Connector edge hops for ${target.name || target.fqdn}`, "skipped", "No cloud path probe for this target."));
      continue;
    }
    try {
      const rawHops = hopsFromPayload(await io.api.getCloudPath(deviceId, probed.appId, probed.probeId));
      if (rawHops.length === 0) {
        checks.push(
          check("path", `Path to ${target.name || target.fqdn}`, "unknown", "The cloud path probe has no recent hop sample."),
        );
        checks.push(
          check("ac-edge", `App Connector edge hops for ${target.name || target.fqdn}`, "unknown", "No hop sample to measure the connector edge."),
        );
        continue;
      }
      const analysis = analyzePath(rawHops, connectorAddresses);
      paths.push({ target: target.name || target.fqdn, hops: analysis.hops });
      const clientEdge =
        analysis.clientEdgeHop === null ? "Client internet edge was not visible." : `Client internet edge is hop ${analysis.clientEdgeHop}.`;
      checks.push(
        check("path", `Path to ${target.name || target.fqdn}`, "pass", `${analysis.hops.length} hops. ${clientEdge}`, [
          ...analysis.hops.map(
            (hop) =>
              `${hop.hop} ${hop.address} ${hop.kind} lat=${hop.latencyMs ?? "n/a"} ms loss=${hop.lossPct ?? "n/a"}%`,
          ),
        ]),
      );
      if (analysis.connectorHop === null) {
        checks.push(
          check(
            "ac-edge",
            `App Connector edge hops for ${target.name || target.fqdn}`,
            "unknown",
            "No App Connector address from ZPA appeared in this cloud path.",
          ),
        );
      } else if (analysis.connectorEgressPublic) {
        checks.push(
          check(
            "ac-edge",
            `App Connector edge hops for ${target.name || target.fqdn}`,
            "pass",
            `Connector hop ${analysis.connectorHop} is already a public address, so the hop count to the internet edge is 0.`,
          ),
        );
      } else if (analysis.connectorToEdgeHops === null) {
        checks.push(
          check(
            "ac-edge",
            `App Connector edge hops for ${target.name || target.fqdn}`,
            "unknown",
            `Connector hop ${analysis.connectorHop} was found, and the path has no public hop to measure against.`,
          ),
        );
      } else {
        checks.push(
          check(
            "ac-edge",
            `App Connector edge hops for ${target.name || target.fqdn}`,
            "pass",
            `${analysis.connectorToEdgeHops} hop(s) from connector hop ${analysis.connectorHop} to the nearest public address.`,
          ),
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Cloud path request failed";
      checks.push(check("path", `Path to ${target.name || target.fqdn}`, "fail", message));
      checks.push(check("ac-edge", `App Connector edge hops for ${target.name || target.fqdn}`, "skipped", "Path request failed."));
    }
  }

  if (creds && !input.customerId.trim()) {
    checks.push(check("ac-dedicated", "Dedicated App Connectors", "skipped", "ZPA customer id was not entered."));
    checks.push(check("ac-resources", "App Connector status", "skipped", "ZPA customer id was not entered."));
  } else if (!creds || !io.api) {
    checks.push(check("ac-dedicated", "Dedicated App Connectors", "skipped", "OneAPI credentials were not entered."));
    checks.push(check("ac-resources", "App Connector status", "skipped", "OneAPI credentials were not entered."));
  } else if (zpaError) {
    checks.push(check("ac-dedicated", "Dedicated App Connectors", "fail", zpaError));
    checks.push(check("ac-resources", "App Connector status", "unknown", zpaError));
  } else if (customerReady && targets.length === 0) {
    checks.push(check("ac-dedicated", "Dedicated App Connectors", "unknown", "No PACS targets were entered."));
    checks.push(check("ac-resources", "App Connector status", "unknown", "No PACS targets were entered."));
  } else if (customerReady) {
    try {
      const connectors = zpaConnectors;
      const groups = zpaGroups;
      const fqdns = targets.map((target) => target.fqdn);
      const assessments = assessGroups(zpaSegments, groups, fqdns);
      if (assessments.length === 0) {
        checks.push(
          check("ac-dedicated", "Dedicated App Connectors", "fail", "No ZPA application segment matched the PACS FQDNs."),
        );
        checks.push(
          check(
            "ac-resources",
            "App Connector status",
            "skipped",
            "Skipped because no dedicated App Connector group was found for the PACS targets.",
          ),
        );
      } else {
        const dedicatedGroups = assessments.filter((group) => group.dedicated);
        const shared = assessments.filter((group) => !group.dedicated);
        const counts = assessments.map((group) => {
          if (group.connectorCount >= THRESHOLDS.connectorMinCount) {
            return "pass" as const;
          }
          if (group.connectorCount === 2) {
            return "warn" as const;
          }
          return "fail" as const;
        });
        const countStatus = counts.includes("fail") ? "fail" : counts.includes("warn") ? "warn" : "pass";
        const status = shared.length > 0 ? "fail" : countStatus;
        checks.push(
          check(
            "ac-dedicated",
            "Dedicated App Connectors",
            status,
            assessments
              .map(
                (group) =>
                  `${group.name}: ${group.dedicated ? "dedicated" : `shared with ${group.otherSegmentNames.join(", ") || "another app"}`}, ${group.connectorCount} connector(s)`,
              )
              .join("; "),
          ),
        );
        if (dedicatedGroups.length === 0) {
          checks.push(
            check(
              "ac-resources",
              "App Connector status",
              "skipped",
              "Skipped because the PACS App Connector group(s) are shared with other applications; status is only reported for dedicated connectors.",
            ),
          );
        } else {
          const scoped = connectors.filter((connector) =>
            dedicatedGroups.some((group) => group.id === connector.groupId),
          );
          const resources = assessConnectorResources(scoped);
          checks.push(
            check("ac-resources", "App Connector status", resources.status, resources.summary, resources.evidence),
          );
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "ZPA request failed";
      checks.push(check("ac-dedicated", "Dedicated App Connectors", "fail", message));
      checks.push(check("ac-resources", "App Connector status", "unknown", message));
    }
  }

  checks.push(iperfCheck);

  return {
    siteName: input.siteName.trim() || "Unnamed site",
    generatedAt: now.toISOString(),
    hostname: io.hostname,
    checks,
    paths,
    overall: overallStatus(checks),
  };
}
