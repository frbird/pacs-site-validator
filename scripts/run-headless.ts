/**
 * Headless site validation using .env (no Tauri GUI).
 * Usage: npx tsx scripts/run-headless.ts
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { hostname as osHostname } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { OneApiClient, zscalerApi, type HttpResponse } from "../src/engine/oneapi/client";
import { runValidation } from "../src/engine/run";
import type { RunIo } from "../src/engine/io";
import type { RunInput } from "../src/engine/types";

function localHardwareSerial(): string | null {
  if (process.platform === "darwin") {
    const ran = spawnSync("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], { encoding: "utf8" });
    const match = /"IOPlatformSerialNumber"\s*=\s*"([^"]+)"/.exec(ran.stdout || "");
    return match?.[1]?.trim() || null;
  }
  if (process.platform === "win32") {
    const ran = spawnSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance -ClassName Win32_BIOS).SerialNumber"],
      { encoding: "utf8" },
    );
    const line = (ran.stdout || "")
      .split(/\r?\n/)
      .map((value) => value.trim())
      .find((value) => value.length > 0);
    return line || null;
  }
  return null;
}

function localZdxProbeLog(): string {
  const roots =
    process.platform === "darwin"
      ? ["/Library/Application Support/Zscaler/Logs"]
      : process.platform === "win32"
        ? [join(process.env.ProgramData || "C:\\ProgramData", "Zscaler", "Logs")]
        : [];
  const chunks: string[] = [];
  for (const root of roots) {
    if (!existsSync(root)) {
      continue;
    }
    let names: string[] = [];
    try {
      names = readdirSync(root)
        .filter((name) => /ztraceroute|zwebload/i.test(name) && !/\.zip$/i.test(name))
        .sort()
        .reverse()
        .slice(0, 8);
    } catch {
      continue;
    }
    for (const name of names) {
      try {
        chunks.push(readFileSync(join(root, name), "utf8").slice(-768_000));
      } catch {
        // Ignore unreadable log files.
      }
    }
  }
  return chunks.join("\n");
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnv(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(path)) {
    throw new Error(`Missing ${path}`);
  }
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq < 0) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

async function readBody(response: Response): Promise<HttpResponse> {
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = null;
  }
  return { status: response.status, body, text: text.slice(0, 180) };
}

function tcpRtt(host: string, port: number, samples = 10): number[] {
  const results: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const started = performance.now();
    const result = spawnSync(
      "python3",
      [
        "-c",
        `import socket,sys; s=socket.create_connection((sys.argv[1], int(sys.argv[2])), 3); s.close()`,
        host,
        String(port),
      ],
      { encoding: "utf8" },
    );
    if (result.status === 0) {
      results.push(performance.now() - started);
    }
  }
  return results;
}

function findBundledIperf(): string | null {
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const candidate = join(root, "src-tauri", "resources", "iperf", `darwin-${arch}`, "iperf3");
  return existsSync(candidate) ? candidate : null;
}

function pathIperfVersion(): string | null {
  const which = spawnSync("iperf3", ["--version"], { encoding: "utf8" });
  if (which.status === 0) {
    return which.stdout || which.stderr;
  }
  return null;
}

async function main(): Promise<void> {
  const env = loadEnv(join(root, ".env"));
  const renderFqdns = (env.VISAGE_RENDER_FQDNS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const renderPorts = (env.VISAGE_RENDER_PORTS || "")
    .split(",")
    .map((item) => Number(item.trim()) || 6100);
  const targets = [
    ...renderFqdns.map((fqdn, index) => ({
      name: `Visage Render server`,
      fqdn,
      port: renderPorts[index] ?? 6100,
    })),
    ...(env.VISAGE_BACKEND_FQDN
      ? [
          {
            name: "Visage Backend server",
            fqdn: env.VISAGE_BACKEND_FQDN.trim(),
            port: Number(env.VISAGE_BACKEND_PORT) || 443,
          },
        ]
      : []),
  ];

  const input: RunInput = {
    siteName: env.SITE_NAME || "Headless run",
    targets,
    vanityDomain: env.ZSCALER_VANITY_DOMAIN || "",
    clientId: env.ZSCALER_CLIENT_ID || "",
    clientSecret: env.ZSCALER_CLIENT_SECRET || "",
    customerId: env.ZSCALER_CUSTOMER_ID || "",
    cloud: env.ZSCALER_CLOUD || "",
    iperfEnabled: (env.IPERF_ENABLED || "").toLowerCase() === "true",
    iperfHost: env.IPERF_HOST || "",
    iperfPort: Number(env.IPERF_PORT) || 5201,
  };

  const client = new OneApiClient(
    {
      vanityDomain: input.vanityDomain,
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      customerId: input.customerId,
      cloud: input.cloud,
    },
    async (url, body, headers) =>
      readBody(await fetch(url, { method: "POST", headers, body })),
    async (url, headers) => readBody(await fetch(url, { headers })),
  );

  const bundled = findBundledIperf();
  const io: RunIo = {
    os: process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux",
    hostname: osHostname(),
    hardwareSerial: localHardwareSerial(),
    zccVersion: "headless",
    zdxProcessRunning: false,
    logText: "",
    zdxProbeLog: localZdxProbeLog(),
    tcpRtt: async (host, port) => tcpRtt(host, port),
    api: zscalerApi(client, input.customerId),
    // Only PATH counts as installed; bundled is resolved via stageIperf.
    iperfVersionOutput: pathIperfVersion(),
    stageIperf: async () => {
      if (!bundled) {
        throw new Error("Bundled iperf3 not found under src-tauri/resources/iperf/darwin-*");
      }
      const probe = spawnSync(bundled, ["--version"], { encoding: "utf8" });
      if (probe.status !== 0) {
        throw new Error(`Bundled iperf3 failed --version: ${probe.stderr || probe.stdout || "no output"}`);
      }
      return bundled;
    },
    removeStagedIperf: async () => undefined,
    runIperf: async (binary, args) => {
      const program = binary || "iperf3";
      const ran = spawnSync(program, args, {
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        timeout: 120_000,
      });
      return {
        code: ran.status ?? 1,
        stdout: ran.stdout || "",
        stderr: ran.stderr || ran.error?.message || "",
      };
    },
  };

  console.log(
    JSON.stringify(
      {
        siteName: input.siteName,
        vanity: input.vanityDomain,
        targets: input.targets,
        iperf: input.iperfEnabled ? `${input.iperfHost}:${input.iperfPort}` : "off",
      },
      null,
      2,
    ),
  );

  const report = await runValidation(input, io);
  client.clear();

  const summary = report.checks.map((check) => ({
    id: check.id,
    title: check.title,
    status: check.status,
    summary: check.summary,
  }));
  console.log(JSON.stringify({ overall: report.overall, hostname: report.hostname, checks: summary }, null, 2));

  const failed = report.checks.filter((check) => check.status === "fail");
  if (failed.length > 0) {
    console.error("\nFailed checks detail:");
    for (const check of failed) {
      console.error(`- ${check.id}: ${check.summary}`);
      for (const line of check.evidence.slice(0, 8)) {
        console.error(`  evidence: ${line}`);
      }
    }
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
