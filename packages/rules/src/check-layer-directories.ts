/**
 * Layer-directory check: every rule must declare the layer of the directory it
 * lives in (ADR 0001, "Layer directory constraint").
 *
 * The directory layer is the first directory below rules/, at any depth, so
 * rules/cohort/regulatory/x.yaml belongs to cohort. A file that cannot be
 * checked is a problem, never a pass.
 *
 * This does not use buildRuleStore, which rejects rules for components that
 * are not registered yet.
 *
 * The command-line entry point is check-layer-directories-cli.ts.
 */

import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import yaml from "js-yaml";
import { collectYaml, isObject } from "./check-mandatory-rules.js";
import { LAYER_PRIORITY } from "./types.js";

const ALLOWED_DIRECTORIES = LAYER_PRIORITY.map((layer) => `rules/${layer}/`).join(", ");

/**
 * Reads a rule file's `rules` list. Returns the message lines for the problem
 * if the file cannot be parsed or has no list. Shared with check-field-values.ts.
 */
export function readRuleFile(file: string): { rules: unknown[] } | { problem: string[] } {
  let doc: unknown;
  try {
    doc = yaml.load(readFileSync(file, "utf8"));
  } catch (err) {
    return { problem: ["ERROR", `YAML parse error: ${err instanceof Error ? err.message : String(err)}`] };
  }

  if (!isObject(doc) || !Array.isArray(doc.rules)) {
    return { problem: ["ERROR", 'No "rules" list found.'] };
  }
  return { rules: doc.rules };
}

/** Checks one rule. Returns the message lines for its problem, or none. */
function checkRuleLayer(rule: unknown, index: number, directoryLayer: string): string[] {
  const { id, layer } = isObject(rule) ? rule : {};
  const ruleId = typeof id === "string" ? id : `(no id, number ${index + 1} in the file)`;

  if (typeof layer !== "string") {
    return ["ERROR", `Rule: ${ruleId}`, "No readable layer."];
  }
  if (layer !== directoryLayer) {
    return [
      "LAYER MISMATCH",
      `Rule: ${ruleId}`,
      `Declared layer: ${layer}`,
      `Directory layer: ${directoryLayer}`,
    ];
  }
  return [];
}

/** Checks one file. Returns one list of message lines per problem. */
function checkFile(file: string, rulesDir: string): string[][] {
  const [directoryLayer] = relative(rulesDir, file).split(sep);
  if (!LAYER_PRIORITY.some((layer) => layer === directoryLayer)) {
    return [["MISPLACED FILE", `Rule files must be in one of: ${ALLOWED_DIRECTORIES}`]];
  }

  const read = readRuleFile(file);
  if ("problem" in read) return [read.problem];
  return read.rules
    .map((rule: unknown, index) => checkRuleLayer(rule, index, directoryLayer))
    .filter((problem) => problem.length > 0);
}

/**
 * Checks every YAML file under <repoRoot>/rules and prints the result.
 *
 * @returns The process exit code: 1 if there is any problem, otherwise 0
 *          (including when there is nothing to check).
 */
export function runLayerDirectoryCheck(repoRoot: string): 0 | 1 {
  const rulesDir = join(repoRoot, "rules");

  if (!existsSync(rulesDir)) {
    console.log("check-layer-directories: no rules/ directory found — nothing to check.");
    return 0;
  }

  const files = collectYaml(rulesDir);

  if (files.length === 0) {
    console.log("check-layer-directories: no YAML files found under rules/ — nothing to check.");
    return 0;
  }

  let totalProblems = 0;

  for (const file of files) {
    for (const [heading, ...details] of checkFile(file, rulesDir)) {
      console.error(`${heading}: ${relative(repoRoot, file)}`);
      for (const line of details) console.error(`  ${line}`);
      totalProblems++;
    }
  }

  if (totalProblems > 0) {
    console.error(
      `\ncheck-layer-directories: ${totalProblems} problem(s) found across ${files.length} file(s).`
    );
    return 1;
  }

  console.log(
    `✓ Layer-directory check passed (${files.length} rule file${files.length === 1 ? "" : "s"} checked)`
  );
  return 0;
}
