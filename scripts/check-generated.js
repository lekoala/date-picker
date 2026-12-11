/**
 * Drift gate for the committed generated artifacts (custom-elements.json and
 * the dist bundle/declaration output).
 *
 * Run after `bun run sync`. The gate catches one mistake: source committed
 * without its regenerated artifacts. It therefore fails only when the build
 * inputs match HEAD and the regenerated artifacts do not, which is always the
 * case in CI's clean checkout.
 *
 * With uncommitted build inputs (a source edit mid-task), regenerated
 * artifacts legitimately differ from HEAD: the gate passes and reminds you to
 * commit them together with the source.
 */

import { execFileSync } from "node:child_process";

const artifacts = ["custom-elements.json", "dist"];
// Everything the build reads. Docs, tests and demo do not affect artifacts.
const inputs = ["src", "scripts", "package.json", "bun.lock", "tsconfig.types.json", "jsconfig.json"];

/** @param {string[]} paths */
const changed = (paths) =>
  execFileSync("git", ["status", "--porcelain", "--", ...paths], { encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const dirtyArtifacts = changed(artifacts);

if (!dirtyArtifacts.length) {
  console.log("generated artifacts in sync");
  process.exit(0);
}

if (changed(inputs).length) {
  console.log(
    `generated artifacts regenerated from uncommitted build inputs (${dirtyArtifacts.length} changed): commit them with the source`,
  );
  process.exit(0);
}

console.error("Generated artifacts are out of date with the committed source.");
console.error("Run `bun run sync` and commit the result:");
for (const line of dirtyArtifacts) console.error(`  ${line}`);
process.exit(1);
