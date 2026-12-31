import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2] ?? "";
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`Expected a version like 0.3.1, received "${version}".`);
}

function writeJson(path, update) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  update(data);
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

writeJson("package.json", (data) => {
  data.version = version;
});
writeJson("package-lock.json", (data) => {
  data.version = version;
  if (data.packages?.[""]) {
    data.packages[""].version = version;
  }
});
writeJson("src-tauri/tauri.conf.json", (data) => {
  data.version = version;
});

const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").replace(
  /^version = "[^"]+"/m,
  `version = "${version}"`,
);
writeFileSync("src-tauri/Cargo.toml", cargo);
