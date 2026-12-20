/**
 * Field-value check: every value in a rule's `set` must match the target
 * component's field declaration (issue #47).
 *
 * - `visible` must be a boolean in every rule, with or without a definition.
 * - When the component has a definition under packages/components/, every
 *   other value must match its declared type, and undeclared fields fail.
 * - When it has none, the other values cannot be checked: a notice names
 *   them, and the summary counts them. The notice alone does not fail.
 *
 * Values are checked by checkFieldValue, which the loader also uses. This
 * does not use buildRuleStore, which rejects rules for components that are
 * not registered yet.
 *
 * The command-line entry point is check-field-values-cli.ts.
 */

import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import yaml from "js-yaml";
import { readRuleFile } from "./check-layer-directories.js";
import { collectYaml, isObject } from "./check-mandatory-rules.js";
import {
  checkFieldValue,
  checkVisibleValue,
  describeExpected,
  formatValue,
  type FieldValueProblem,
} from "./field-values.js";
import type { ComponentDefinition } from "./types.js";
import { validateComponentDefinition } from "./validator.js";

/** One problem: a heading line naming a file or id, then indented details. */
interface Problem {
  heading: string;
  details: string[];
}

interface Definition {
  component: ComponentDefinition;
  /** Path relative to the repo root. */
  path: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Reads every component definition under packages/components/, skipping
 * node_modules, keyed by the definition's id. Ids defined more than once are
 * left out and reported.
 */
function loadDefinitions(repoRoot: string): { definitions: Map<string, Definition>; problems: Problem[] } {
  const dir = join(repoRoot, "packages", "components");
  const problems: Problem[] = [];
  const byId = new Map<string, Definition[]>();

  for (const file of existsSync(dir) ? collectYaml(dir, ["node_modules"]) : []) {
    const path = relative(repoRoot, file);
    let doc: unknown;
    try {
      doc = yaml.load(readFileSync(file, "utf8"));
    } catch (err) {
      problems.push({ heading: `ERROR: ${path}`, details: [`YAML parse error: ${errorMessage(err)}`] });
      continue;
    }
    try {
      const component = validateComponentDefinition(doc);
      byId.set(component.id, [...(byId.get(component.id) ?? []), { component, path }]);
    } catch (err) {
      problems.push({
        heading: `ERROR: ${path}`,
        details: [`Not a valid component definition: ${errorMessage(err)}`],
      });
    }
  }

  const definitions = new Map<string, Definition>();
  for (const [id, found] of byId) {
    if (found.length === 1) {
      definitions.set(id, found[0]);
    } else {
      problems.push({
        heading: `DUPLICATE COMPONENT ID: ${id}`,
        details: [`Defined in: ${found.map((d) => d.path).join(", ")}`],
      });
    }
  }
  return { definitions, problems };
}

function valueProblem(
  path: string,
  ruleId: string,
  componentId: string,
  field: string,
  value: unknown,
  problem: FieldValueProblem,
  definition: Definition | undefined
): Problem {
  const undeclared = problem.kind === "undeclared";
  const expected =
    undeclared && definition
      ? `a field declared in ${definition.path} (${Object.keys(definition.component.fields).join(", ")})`
      : describeExpected(problem);
  return {
    heading: `${undeclared ? "UNDECLARED FIELD" : "INVALID VALUE"}: ${path}`,
    details: [
      `Rule: ${ruleId}`,
      `Component: ${componentId}`,
      `Field: ${field} = ${formatValue(value)}`,
      `Expected: ${expected}`,
    ],
  };
}

interface RuleFileResult {
  problems: Problem[];
  notices: Problem[];
  checked: number;
  unchecked: number;
}

function checkRuleFile(path: string, rules: unknown[], definitions: Map<string, Definition>): RuleFileResult {
  const result: RuleFileResult = { problems: [], notices: [], checked: 0, unchecked: 0 };

  rules.forEach((rule, index) => {
    const ruleId =
      isObject(rule) && typeof rule.id === "string" ? rule.id : `(no id, number ${index + 1} in the file)`;
    if (!isObject(rule) || typeof rule.target_component !== "string" || !isObject(rule.set)) {
      result.problems.push({
        heading: `ERROR: ${path}`,
        details: [`Rule: ${ruleId}`, "No readable target_component or set."],
      });
      return;
    }

    const componentId = rule.target_component;
    const definition = definitions.get(componentId);
    const notChecked: string[] = [];

    for (const [field, value] of Object.entries(rule.set)) {
      let problem: FieldValueProblem | null;
      if (definition) {
        problem = checkFieldValue(field, value, definition.component.fields);
      } else if (field === "visible") {
        problem = checkVisibleValue(value);
      } else {
        notChecked.push(field);
        continue;
      }
      result.checked++;
      if (problem) {
        result.problems.push(valueProblem(path, ruleId, componentId, field, value, problem, definition));
      }
    }

    if (notChecked.length > 0) {
      result.unchecked += notChecked.length;
      result.notices.push({
        heading: `NOTICE: ${path}`,
        details: [
          `Rule: ${ruleId}`,
          `Component: ${componentId} has no definition under packages/components/`,
          `Fields not checked: ${notChecked.join(", ")}`,
        ],
      });
    }
  });

  return result;
}

function print(problem: Problem, log: (line: string) => void): void {
  log(problem.heading);
  for (const line of problem.details) log(`  ${line}`);
}

/**
 * Checks every rule file under <repoRoot>/rules against the component
 * definitions under <repoRoot>/packages/components and prints the result.
 *
 * @returns The process exit code: 1 if there is any problem, otherwise 0
 *          (including when there is nothing to check).
 */
export function runFieldValueCheck(repoRoot: string): 0 | 1 {
  const { definitions, problems } = loadDefinitions(repoRoot);
  const rulesDir = join(repoRoot, "rules");
  const files = existsSync(rulesDir) ? collectYaml(rulesDir) : [];

  if (!existsSync(rulesDir)) {
    console.log("check-field-values: no rules/ directory found — nothing to check.");
  } else if (files.length === 0) {
    console.log("check-field-values: no YAML files found under rules/ — nothing to check.");
  }

  let checked = 0;
  let unchecked = 0;

  for (const file of files) {
    const path = relative(repoRoot, file);
    const read = readRuleFile(file);
    if ("problem" in read) {
      const [heading, ...details] = read.problem;
      problems.push({ heading: `${heading}: ${path}`, details });
      continue;
    }
    const result = checkRuleFile(path, read.rules, definitions);
    problems.push(...result.problems);
    result.notices.forEach((notice) => print(notice, console.log));
    checked += result.checked;
    unchecked += result.unchecked;
  }

  if (problems.length > 0) {
    problems.forEach((problem) => print(problem, console.error));
    console.error(
      `\ncheck-field-values: ${problems.length} problem(s) found across ${files.length} rule file(s). ` +
        `${unchecked} value(s) were not checked because their component has no definition.`
    );
    return 1;
  }

  if (files.length > 0) {
    const counted = `${files.length} rule file${files.length === 1 ? "" : "s"}`;
    console.log(
      unchecked === 0
        ? `✓ Field-value check passed (${counted}): all ${checked} value(s) checked.`
        : `✓ Field-value check passed (${counted}): ${checked} value(s) checked, ` +
            `${unchecked} value(s) not checked because their component has no definition.`
    );
  }
  return 0;
}
