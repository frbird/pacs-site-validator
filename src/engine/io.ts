import type { ZscalerApi } from "./oneapi/client";

export interface RunIo {
  os: "darwin" | "win32" | "linux";
  hostname: string;
  /** Raw platform serial (ZDX stores SHA-256 of this as hardware.hw_serial). */
  hardwareSerial: string | null;
  zccVersion: string | null;
  zdxProcessRunning: boolean;
  logText: string;
  /** Optional dedicated UPM traceroute/webload log text for ZDX probe host:port inventory. */
  zdxProbeLog?: string | null;
  tcpRtt: (host: string, port: number) => Promise<number[]>;
  api: ZscalerApi | null;
  iperfVersionOutput: string | null;
  stageIperf: () => Promise<string>;
  removeStagedIperf: () => Promise<void>;
  runIperf: (binary: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
}
