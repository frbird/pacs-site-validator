import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "resources", "iperf");
const sourceUrl = "https://github.com/esnet/iperf/releases/download/3.21/iperf-3.21.tar.gz";
const checksumUrl = "https://github.com/esnet/iperf/releases/download/3.21/iperf-3.21.tar.gz.sha256";
const work = join(root, ".build");

const sourceResponse = await fetch(sourceUrl);
if (!sourceResponse.ok) {
  throw new Error(`iperf source download failed: ${sourceResponse.status}`);
}
const archive = Buffer.from(await sourceResponse.arrayBuffer());
const checksumResponse = await fetch(checksumUrl);
const expected = (await checksumResponse.text()).trim().split(/\s+/)[0];
const actual = createHash("sha256").update(archive).digest("hex");
if (actual !== expected) {
  throw new Error(`iperf 3.21 checksum mismatch: ${actual}`);
}

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const tarPath = join(work, "iperf-3.21.tar.gz");
await import("node:fs").then((fs) => fs.writeFileSync(tarPath, archive));
execFileSync("tar", ["-xzf", tarPath, "-C", work], { stdio: "inherit" });
const src = join(work, "iperf-3.21");
execFileSync("./configure", ["--prefix", join(work, "prefix"), "--disable-shared"], { cwd: src, stdio: "inherit" });
execFileSync("make", ["-j4"], { cwd: src, stdio: "inherit" });
const builtPath = join(src, "src", "iperf3");
const built = readFileSync(builtPath);
if (built.subarray(0, 2).toString() === "#!") {
  throw new Error(`${builtPath} is a libtool wrapper. Expected a Mach-O binary from --disable-shared.`);
}
const arch = process.arch === "arm64" ? "arm64" : "x64";
const destDir = join(root, `darwin-${arch}`);
mkdirSync(destDir, { recursive: true });
const dest = join(destDir, "iperf3");
await import("node:fs").then((fs) => {
  fs.writeFileSync(dest, built, { mode: 0o755 });
});
rmSync(work, { recursive: true, force: true });
console.log(`wrote ${dest}`);
console.log("Windows still needs the Cygwin 3.21 iperf3.exe and cyg*.dll files in resources/iperf/windows-x64/.");
