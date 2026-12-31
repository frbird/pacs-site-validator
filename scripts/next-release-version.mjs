import { execFileSync } from "node:child_process";

const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" })
  .split("\n")
  .map((tag) => tag.trim())
  .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));

if (tags.length === 0) {
  process.stdout.write("0.1.0\n");
  process.exit(0);
}

const latest = tags
  .map((tag) => tag.slice(1).split(".").map(Number))
  .sort((left, right) => left[0] - right[0] || left[1] - right[1] || left[2] - right[2])
  .at(-1);

process.stdout.write(`${latest[0]}.${latest[1]}.${latest[2] + 1}\n`);
