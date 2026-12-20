/**
 * Mandatory-rule check: finds rules that hide or demote a never-hide component.
 *
 * A violation occurs when a rule targeting a never-hide component:
 *   - sets visible: false (visibility violation)
 *   - sets min_size to 0 or null (demotion violation)
 *   - sets position to "hidden" or "off-screen" (demotion violation)
 *
 * The command-line entry point is check-mandatory-rules-cli.ts.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import yaml from "js-yaml";
import { NEVER_HIDE_COMPONENTS } from "./types.js";

export interface Violation {
  ruleId: string;
  component: string;
  field: string;
  value: unknown;
}

const HIDDEN_POSITIONS: readonly unknown[] = ["hidden", "off-screen"];

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Checks a single parsed rule. The type accepts a file path label for callers,
 * but the result does not depend on it.
 */
export const checkRule: (rule: unknown, filePath: string) => Violation[] = (rule) => {
  if (!isObject(rule) || !isObject(rule.set)) return [];

  const { target_component: component, set } = rule;
  if (typeof component !== "string" || !NEVER_HIDE_COMPONENTS.includes(component)) return [];

  const ruleId = String(rule.id ?? "(unknown)");
  const violations: Violation[] = [];

  if (set.visible === false) {
    violations.push({ ruleId, component, field: "visible", value: set.visible });
  }
  if (set.min_size === 0 || set.min_size === null) {
    violations.push({ ruleId, component, field: "min_size", value: set.min_size });
  }
  if (HIDDEN_POSITIONS.includes(set.position)) {
    violations.push({ ruleId, component, field: "position", value: set.position });
  }

  return violations;
};

/** Checks a parsed YAML document: either a {rules: [...]} file or a bare rule. */
export function checkDocument(doc: unknown, filePath: string): Violation[] {
  if (!isObject(doc)) return [];
  const rules: unknown[] = Array.isArray(doc.rules) ? doc.rules : [doc];
  return rules.flatMap((rule) => checkRule(rule, filePath));
}

export function collectYaml(dir: string, skipDirectories: readonly string[] = []): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      return skipDirectories.includes(entry) ? [] : collectYaml(full, skipDirectories);
    }
    return entry.endsWith(".yaml") || entry.endsWith(".yml") ? [full] : [];
  });
}

/**
 * Checks every YAML file under <repoRoot>/rules and prints the result.
 *
 * @returns The process exit code: 1 if there is any violation or YAML parse
 *          error, otherwise 0 (including when there is nothing to check).
 */
export function runMandatoryRuleCheck(repoRoot: string): 0 | 1 {
  const rulesDir = join(repoRoot, "rules");

  if (!existsSync(rulesDir)) {
    console.log("check-mandatory-rules: no rules/ directory found — nothing to check.");
    return 0;
  }

  const files = collectYaml(rulesDir);

  if (files.length === 0) {
    console.log("check-mandatory-rules: no YAML files found under rules/ — nothing to check.");
    return 0;
  }

  let totalViolations = 0;

  for (const file of files) {
    const rel = relative(repoRoot, file);

    let doc: unknown;
    try {
      doc = yaml.load(readFileSync(file, "utf8"));
    } catch (err) {
      console.error(`ERROR: ${rel}`);
      console.error(`  YAML parse error: ${err instanceof Error ? err.message : String(err)}`);
      totalViolations++;
      continue;
    }

    for (const v of checkDocument(doc, rel)) {
      console.error(`VIOLATION: ${rel}`);
      console.error(`  Rule: ${v.ruleId}`);
      console.error(`  Component: ${v.component} (never-hide)`);
      console.error(`  Field: ${v.field} = ${JSON.stringify(v.value)}`);
      totalViolations++;
    }
  }

  if (totalViolations > 0) {
    console.error(
      `\ncheck-mandatory-rules: ${totalViolations} violation(s) found across ${files.length} file(s).`
    );
    return 1;
  }

  console.log(
    `\u2713 Mandatory-rule check passed (${files.length} rule file${files.length === 1 ? "" : "s"} checked)`
  );
  return 0;
}
