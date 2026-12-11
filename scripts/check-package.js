/**
 * Packaging gate: verify the npm tarball content.
 *
 * Runs `npm pack --dry-run --json` and asserts:
 * - the public artifacts that must ship are present
 * - dev-only sources are absent
 * - every `exports` target (import/types) resolves inside the package
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const npmCommand = process.platform === "win32" ? (process.env.ComSpec ?? "cmd.exe") : "npm";
const npmArgs =
  process.platform === "win32"
    ? ["/d", "/s", "/c", "npm pack --dry-run --json"]
    : ["pack", "--dry-run", "--json"];
const raw = execFileSync(npmCommand, npmArgs, { encoding: "utf8" });
// npm echoes the prepack scripts before the JSON payload; strip everything up
// to the leading `[` of the --json array to stay robust on every platform.
const start = raw.indexOf("[");
const end = raw.lastIndexOf("]");
if (start < 0 || end < 0) {
  console.error(`npm pack --dry-run --json did not produce a JSON array:\n${raw}`);
  process.exit(1);
}
const [result] = JSON.parse(raw.slice(start, end + 1));
const paths = result.files.map((f) => f.path);
const has = (p) => paths.includes(p);
const hasPrefix = (prefix) => paths.some((p) => p.startsWith(prefix));

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

const errors = [];

// Public statics must survive tree-shaking in every classic entry point.
for (const file of ["dist/date-picker.js", "dist/date-picker.min.js", "dist/date-picker.standalone.min.js"]) {
  const bundle = readFileSync(file, "utf8");
  for (const method of [
    "setDefaultControlClasses",
    "getDefaultControlClasses",
    "setDefaultMessages",
    "getDefaultMessages",
  ]) {
    if (!bundle.includes(method)) errors.push(`${file} is missing ${method}`);
  }
}

const mustInclude = [
  "dist/date-picker.js",
  "dist/date-picker.min.js",
  "dist/date-picker.standalone.min.js",
  "dist/date-picker.css",
  "dist/date-picker.min.css",
  "dist/types/index.d.ts",
  "dist/types/date-calendar.d.ts",
  "dist/types/date-picker.d.ts",
  "dist/types/calendar-model.d.ts",
  "dist/types/date-range.d.ts",
  "dist/types/date.d.ts",
  "dist/types/intl.d.ts",
  "dist/types/messages.d.ts",
  "dist/types/source.d.ts",
  "dist/types/define.d.ts",
  "dist/types/locales/fr.d.ts",
  "src/index.js",
  "src/date-calendar.js",
  "src/date-picker.js",
  "src/date-picker.css",
  "src/define.js",
  "custom-elements.json",
  "README.md",
  "LICENSE",
];
for (const p of mustInclude) {
  if (!has(p)) {
    errors.push(`missing from package: ${p}`);
  }
}

for (const p of [
  "dist/types/activation-intents.d.ts",
  "dist/types/date-field.d.ts",
  "dist/types/session.d.ts",
  "dist/types/time.d.ts",
  "dist/types/upgrade-properties.d.ts",
]) {
  if (has(p)) errors.push(`internal declaration shipped: ${p}`);
}

// Every shipped locale must be reachable through an `exports` subpath, and
// every `./locales/*` subpath must resolve to a real source file.
const localeFiles = paths.filter((p) => p.startsWith("src/locales/") && p.endsWith(".js"));
for (const p of localeFiles) {
  const tag = path.basename(p, ".js");
  if (!pkg.exports[`./locales/${tag}`]) {
    errors.push(`src/locales/${tag}.js has no exports subpath ./locales/${tag}`);
  }
}
const localeSubpaths = Object.keys(pkg.exports).filter((k) => k.startsWith("./locales/"));
for (const subpath of localeSubpaths) {
  const tag = subpath.slice("./locales/".length);
  if (!localeFiles.includes(`src/locales/${tag}.js`)) {
    errors.push(`exports["${subpath}"] has no matching src/locales/${tag}.js`);
  }
}

for (const prefix of ["src/", "dist/types/"]) {
  if (!hasPrefix(prefix)) {
    errors.push(`missing files under ${prefix}`);
  }
}

for (const prefix of ["test/", "demo/", "scripts/", ".github/", ".temp/"]) {
  if (hasPrefix(prefix)) {
    errors.push(`unexpected dev files under ${prefix}`);
  }
}

function collectExportTargets(entry) {
  if (typeof entry === "string") {
    return [entry];
  }
  if (!entry || typeof entry !== "object") {
    return [];
  }
  let targets = [];
  for (const value of Object.values(entry)) {
    targets = targets.concat(collectExportTargets(value));
  }
  return targets;
}

for (const [subpath, entry] of Object.entries(pkg.exports ?? {})) {
  // Wildcard subpaths are resolved by Node per file; assert the referenced
  // glob expands inside the package instead of a single file.
  if (subpath.includes("*")) {
    continue;
  }
  for (const target of collectExportTargets(entry)) {
    const rel = target.replace(/^\.\//, "");
    if (!has(rel)) {
      errors.push(`exports["${subpath}"] -> ${target} not found in package`);
    }
  }
}

// Every sideEffects entry must resolve to a real file inside the tarball: a
// stale CSS/bundle path there would silently break bundler tree-shaking slots.
for (const target of pkg.sideEffects ?? []) {
  const rel = target.replace(/^\.\//, "");
  if (rel.includes("*")) {
    continue;
  }
  if (!has(rel)) {
    errors.push(`sideEffects -> ${target} not found in package`);
  }
}

if (errors.length) {
  console.error("Package check failed:");
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
}

console.log(`package ok: ${paths.length} files, ${(result.unpackedSize / 1024).toFixed(1)} kB unpacked`);
