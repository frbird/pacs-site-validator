import { invoke } from "@tauri-apps/api/core";
import type { RunIo } from "../engine/io";
import { OneApiClient, zscalerApi, type HttpGetter, type HttpPoster, type HttpResponse } from "../engine/oneapi/client";
import { reportHtml, reportJson, reportMarkdown, reportPdf } from "../engine/report/render";
import { runValidation } from "../engine/run";
import type { RunInput, SiteReport } from "../engine/types";
import { invokeErrorMessage } from "../engine/errors";

interface HostSnapshot {
  os: "darwin" | "win32" | "linux";
  hostname: string;
  hardware_serial: string | null;
  zcc_version: string | null;
  zdx_process_running: boolean;
  log_text: string;
  zdx_probe_log: string;
}

/** Native HTTP via Rust — webview fetch hits WKWebView CORS / "Load failed" for OneAPI. */
async function nativeHttp(method: string, url: string, body: string | null, headers: Record<string, string>): Promise<HttpResponse> {
  return invoke<HttpResponse>("http_request", {
    args: { method, url, body, headers },
  });
}

const post: HttpPoster = async (url, body, headers) => nativeHttp("POST", url, body, headers);
const get: HttpGetter = async (url, headers) => nativeHttp("GET", url, null, headers);

export async function prepareMachine(): Promise<void> {
  await invoke("cleanup_managed_iperf");
}

export async function executeRun(input: RunInput): Promise<SiteReport> {
  const snap = await invoke<HostSnapshot>("host_snapshot");
  const client =
    input.vanityDomain.trim() && input.clientId.trim() && input.clientSecret.trim()
      ? new OneApiClient(
          {
            vanityDomain: input.vanityDomain.trim(),
            clientId: input.clientId.trim(),
            clientSecret: input.clientSecret,
            customerId: input.customerId.trim(),
            cloud: input.cloud.trim(),
          },
          post,
          get,
        )
      : null;
  const io: RunIo = {
    os: snap.os,
    hostname: snap.hostname,
    hardwareSerial: snap.hardware_serial,
    zccVersion: snap.zcc_version,
    zdxProcessRunning: snap.zdx_process_running,
    logText: snap.log_text,
    zdxProbeLog: snap.zdx_probe_log,
    tcpRtt: (host, port) => invoke<number[]>("tcp_rtt", { host, port, samples: 10 }),
    api: client ? zscalerApi(client, input.customerId.trim()) : null,
    iperfVersionOutput: await invoke<string | null>("iperf_version"),
    stageIperf: async () => {
      try {
        return await invoke<string>("stage_iperf");
      } catch (error) {
        throw new Error(invokeErrorMessage(error, "Could not resolve the bundled iperf3 binary."));
      }
    },
    removeStagedIperf: () => invoke("remove_staged_iperf"),
    runIperf: async (binary, args) => {
      try {
        return await invoke("run_iperf", { binary, args });
      } catch (error) {
        throw new Error(invokeErrorMessage(error, "iperf3 failed to start."));
      }
    },
  };
  try {
    return await runValidation(input, io);
  } finally {
    client?.clear();
  }
}

export async function exportReport(report: SiteReport, secret: string, formats: string[]): Promise<string[]> {
  const saved: string[] = [];
  const stamp = report.generatedAt.slice(0, 19).replaceAll(":", "");
  const stem = `${report.siteName.replace(/[^\w.-]+/g, "-") || "site"}-${stamp}`;
  if (formats.includes("json")) {
    const path = await invoke<string | null>("save_text", { name: `${stem}.json`, contents: reportJson(report, secret) });
    if (path) {
      saved.push(path);
    }
  }
  if (formats.includes("markdown")) {
    const path = await invoke<string | null>("save_text", { name: `${stem}.md`, contents: reportMarkdown(report, secret) });
    if (path) {
      saved.push(path);
    }
  }
  if (formats.includes("html")) {
    const path = await invoke<string | null>("save_text", { name: `${stem}.html`, contents: reportHtml(report, secret) });
    if (path) {
      saved.push(path);
    }
  }
  if (formats.includes("pdf")) {
    const bytes = await reportPdf(report, secret);
    const path = await invoke<string | null>("save_bytes", { name: `${stem}.pdf`, bytes: Array.from(bytes) });
    if (path) {
      saved.push(path);
    }
  }
  return saved;
}

export async function finishSession(): Promise<void> {
  try {
    await invoke("remove_staged_iperf");
  } catch {
    // Still close even if staged iperf cleanup fails.
  }
  await invoke("close_window");
}
