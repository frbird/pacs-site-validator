import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { homedir, platform, arch } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const checkOnly = process.argv.includes("--check");
const buildRelease = process.argv.includes("--build");
const env = { ...process.env };
const cargoHome = join(homedir(), ".cargo", "bin");

env.PATH = existsSync(cargoHome) ? `${cargoHome}${delimiter}${env.PATH ?? ""}` : env.PATH ?? "";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: "inherit",
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function cargoReady() {
  const result = spawnSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
    cwd: join(root, "src-tauri"),
    env,
    encoding: "utf8",
  });
  return result.status === 0;
}

function installRust() {
  console.log("Installing Rust. This is required once so the desktop app can build.");
  if (platform() === "win32") {
    const init = join(root, "rustup-init.exe");
    run("powershell", [
      "-NoProfile",
      "-Command",
      `Invoke-WebRequest https://win.rustup.rs/x86_64 -OutFile '${init}'; & '${init}' -y; Remove-Item '${init}'`,
    ]);
  } else {
    run("sh", ["-c", "curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --default-toolchain stable"]);
  }
  env.PATH = `${cargoHome}${delimiter}${env.PATH}`;
}

function bundledIperf() {
  const cpu = arch() === "arm64" ? "arm64" : "x64";
  if (platform() === "win32") {
    return join(root, "src-tauri", "resources", "iperf", "windows-x64", "iperf3.exe");
  }
  if (platform() === "darwin") {
    return join(root, "src-tauri", "resources", "iperf", `darwin-${cpu}`, "iperf3");
  }
  return null;
}

if (!existsSync(join(root, "node_modules", "@tauri-apps", "cli"))) {
  console.log("Installing npm packages.");
  run("npm", ["install"]);
}

if (!cargoReady()) {
  installRust();
}
if (!cargoReady()) {
  console.error("Rust is installed, but cargo metadata still failed. Open a new terminal and run this script again.");
  process.exit(1);
}

const iperf = bundledIperf();
if (iperf && !existsSync(iperf)) {
  if (platform() === "darwin") {
    console.log("Building the iperf 3.21 client for this Mac.");
    run("node", ["scripts/fetch-iperf.mjs"]);
  } else {
    console.log(`iperf 3.21 is not bundled at ${iperf}. Throughput staging will fail until that folder is filled. Other checks still run.`);
  }
}

if (checkOnly) {
  console.log("Ready. cargo is on PATH for the app launch.");
  process.exit(0);
}

if (buildRelease) {
  console.log("Building a release app for field use (unsigned).");
  run("npx", ["tauri", "build"], { shell: platform() === "win32" });
  const bundleDir = join(root, "src-tauri", "target", "release", "bundle");
  console.log(`Done. Look under ${bundleDir} for the .app / .dmg / .msi / .exe.`);
  process.exit(0);
}

const child = spawn("npx", ["tauri", "dev"], { cwd: root, env, stdio: "inherit", shell: platform() === "win32" });
child.on("exit", (code) => process.exit(code ?? 0));
