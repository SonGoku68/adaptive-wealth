/**
 * Tests for the field-value check (issue #47). Each test fills a temporary
 * repo's rules/ and packages/components/ directories. The real command is
 * tested in check-rules-command.test.ts.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import yaml from "js-yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFieldValueCheck } from "../check-field-values.js";
import { runMandatoryRuleCheck } from "../check-mandatory-rules.js";
import type { FieldDeclaration } from "../types.js";
import { FIELD_VALUE_CASES, VISIBLE_ACCEPTED, VISIBLE_REJECTED } from "./field-value-cases.js";

let repo: string;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "field-values-"));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(repo, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** Writes a rule file; `set` is YAML flow-map text, e.g. `{visible: true}`. */
function writeRule(path: string, set: string, id = "r1", component = "chart"): void {
  write(
    `rules/${path}`,
    `rules:\n  - id: ${id}\n    layer: cohort\n    target_component: ${component}\n    set: ${set}\n`
  );
}

function definition(id: string, fields: Record<string, FieldDeclaration>): string {
  return yaml.dump({
    id,
    label: "Test component",
    atomic_level: "atom",
    ...(id === "risk-warning" ? { never_hide: true } : {}),
    fields,
  });
}

function writeDefinition(
  path: string,
  fields: Record<string, FieldDeclaration>,
  id = "chart"
): void {
  write(`packages/components/${path}`, definition(id, fields));
}

function runCheck() {
  const lines = { stdout: "", stderr: "" };
  vi.spyOn(console, "log").mockImplementation((line) => void (lines.stdout += `${line}\n`));
  vi.spyOn(console, "error").mockImplementation((line) => void (lines.stderr += `${line}\n`));
  const code = runFieldValueCheck(repo);
  return { code, ...lines };
}

function invalid(
  file: string,
  rule: string,
  component: string,
  field: string,
  value: string,
  expected: string
): string {
  return (
    `INVALID VALUE: rules/${file}\n` +
    `  Rule: ${rule}\n` +
    `  Component: ${component}\n` +
    `  Field: ${field} = ${value}\n` +
    `  Expected: ${expected}\n`
  );
}

describe("every row of the type table", () => {
  it.each(FIELD_VALUE_CASES)(
    "$yaml for $declaration.type field (ok: $ok)",
    ({ declaration, yaml: value, ok }) => {
      writeDefinition("chart.yaml", { visible: { type: "boolean" }, f: declaration });
      writeRule("cohort/a.yaml", `{f: ${value}}`);

      const { code, stdout, stderr } = runCheck();

      expect(code).toBe(ok ? 0 : 1);
      if (ok) {
        expect(stderr).toBe("");
        expect(stdout).toContain("\u2713 Field-value check passed");
      } else {
        expect(stderr).toContain(
          "INVALID VALUE: rules/cohort/a.yaml\n  Rule: r1\n  Component: chart\n  Field: f = "
        );
      }
    }
  );

  it("prints the value and the expected type or allowed values", () => {
    writeDefinition("chart.yaml", {
      visible: { type: "boolean" },
      on: { type: "boolean" },
      title: { type: "string" },
      count: { type: "number" },
      size: { type: "enum", enum_values: ["small", "large"] },
      free: { type: "enum" },
      place: { type: "position", enum_values: ["inline", "footer"] },
      spot: { type: "position" },
    });
    writeRule(
      "cohort/a.yaml",
      '{on: "no", title: 7, count: .nan, size: medium, free: x, place: top, spot: [a]}'
    );

    expect(runCheck()).toEqual({
      code: 1,
      stdout: "",
      stderr:
        invalid("cohort/a.yaml", "r1", "chart", "on", '"no"', "boolean (true or false)") +
        invalid("cohort/a.yaml", "r1", "chart", "title", "7", "string (text)") +
        invalid("cohort/a.yaml", "r1", "chart", "count", "NaN", "number (a finite number)") +
        invalid("cohort/a.yaml", "r1", "chart", "size", '"medium"', "one of: small, large") +
        invalid(
          "cohort/a.yaml",
          "r1",
          "chart",
          "free",
          '"x"',
          "one of the enum_values, but the definition declares none"
        ) +
        invalid("cohort/a.yaml", "r1", "chart", "place", '"top"', "one of: inline, footer") +
        invalid("cohort/a.yaml", "r1", "chart", "spot", '["a"]', "position (text)") +
        "\ncheck-field-values: 7 problem(s) found across 1 rule file(s). " +
        "0 value(s) were not checked because their component has no definition.\n",
    });
  });
});

describe("visible must be a boolean", () => {
  it.each(VISIBLE_REJECTED)("rejects visible: %s without a definition", (value) => {
    writeRule("cohort/a.yaml", `{visible: ${value}}`, "r1", "risk-warning");

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain(
      invalid(
        "cohort/a.yaml",
        "r1",
        "risk-warning",
        "visible",
        JSON.stringify(yaml.load(value)),
        "boolean (true or false)"
      )
    );
  });

  it.each(VISIBLE_REJECTED)("rejects visible: %s with a definition", (value) => {
    writeDefinition("risk.yaml", { visible: { type: "boolean" } }, "risk-warning");
    writeRule("cohort/a.yaml", `{visible: ${value}}`, "r1", "risk-warning");

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain("  Field: visible = ");
    expect(stderr).toContain("  Expected: boolean (true or false)\n");
  });

  it('rejects visible: "false" when the definition declares visible as string', () => {
    writeDefinition("chart.yaml", { visible: { type: "string" } });
    writeRule("cohort/a.yaml", '{visible: "false"}');

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain(
      invalid("cohort/a.yaml", "r1", "chart", "visible", '"false"', "boolean (true or false)")
    );
  });

  it.each(VISIBLE_ACCEPTED.flatMap((value) => [true, false].map((defined) => ({ value, defined }))))(
    "accepts visible: $value (definition: $defined)",
    ({ value, defined }) => {
      if (defined) writeDefinition("risk.yaml", { visible: { type: "boolean" } }, "risk-warning");
      writeRule("cohort/a.yaml", `{visible: ${value}}`, "r1", "risk-warning");

      expect(runCheck()).toMatchObject({ code: 0, stderr: "" });
    }
  );

  it("leaves visible: false on a never-hide component to the mandatory-rule check", () => {
    writeRule("cohort/a.yaml", "{visible: false}", "r1", "risk-warning");

    expect(runCheck()).toMatchObject({ code: 0, stderr: "" });
    expect(runMandatoryRuleCheck(repo)).toBe(1);
  });
});

describe("components without a definition", () => {
  it("prints a notice for the fields it cannot check, and exits 0", () => {
    writeRule("regulatory/a.yaml", "{visible: true, position: top, min_size: 7}", "r1", "risk-warning");
    writeRule("firm/b.yaml", "{expanded: maybe}", "r2", "risk-warning");
    writeRule("cohort/c.yaml", "{visible: true}", "r3", "risk-warning");

    expect(runCheck()).toEqual({
      code: 0,
      stdout:
        "NOTICE: rules/firm/b.yaml\n" +
        "  Rule: r2\n" +
        "  Component: risk-warning has no definition under packages/components/\n" +
        "  Fields not checked: expanded\n" +
        "NOTICE: rules/regulatory/a.yaml\n" +
        "  Rule: r1\n" +
        "  Component: risk-warning has no definition under packages/components/\n" +
        "  Fields not checked: position, min_size\n" +
        "\u2713 Field-value check passed (3 rule files): 2 value(s) checked, " +
        "3 value(s) not checked because their component has no definition.\n",
      stderr: "",
    });
  });

  it("says every value was checked only when that is true", () => {
    writeDefinition("chart.yaml", { visible: { type: "boolean" }, size: { type: "string" } });
    writeRule("cohort/a.yaml", "{visible: true, size: big}");

    expect(runCheck()).toEqual({
      code: 0,
      stdout: "\u2713 Field-value check passed (1 rule file): all 2 value(s) checked.\n",
      stderr: "",
    });
  });
});

describe("undeclared fields", () => {
  it("rejects a field the definition does not declare", () => {
    writeDefinition("nested/chart.yaml", { visible: { type: "boolean" }, size: { type: "string" } });
    writeRule("cohort/a.yaml", "{colour: red}");

    expect(runCheck()).toEqual({
      code: 1,
      stdout: "",
      stderr:
        "UNDECLARED FIELD: rules/cohort/a.yaml\n" +
        "  Rule: r1\n" +
        "  Component: chart\n" +
        '  Field: colour = "red"\n' +
        "  Expected: a field declared in packages/components/nested/chart.yaml (visible, size)\n" +
        "\ncheck-field-values: 1 problem(s) found across 1 rule file(s). " +
        "0 value(s) were not checked because their component has no definition.\n",
    });
  });
});

it.each(["toString", "constructor", "hasOwnProperty"])(
  "treats %s, inherited by every object, as undeclared",
  (field) => {
    writeDefinition("chart.yaml", { visible: { type: "boolean" } });
    writeRule("cohort/a.yaml", `{${field}: x}`);

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain(`UNDECLARED FIELD: rules/cohort/a.yaml\n  Rule: r1\n  Component: chart\n  Field: ${field} = "x"\n`);
  }
);

describe("finding definitions", () => {
  it("matches on the definition's id, not its path, and skips node_modules", () => {
    writeDefinition("anything/else.yml", { visible: { type: "boolean" }, size: { type: "number" } });
    write(
      "packages/components/node_modules/pkg/chart.yaml",
      definition("chart", { visible: { type: "boolean" }, size: { type: "string" } })
    );
    write("packages/components/node_modules/pkg/broken.yaml", "{unclosed");
    writeRule("cohort/a.yaml", '{size: "7"}');

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain(
      invalid("cohort/a.yaml", "r1", "chart", "size", '"7"', "number (a finite number)")
    );
    expect(stderr).not.toContain("node_modules");
  });

  it("fails a definition file that cannot be parsed", () => {
    write("packages/components/broken.yaml", "id: [unclosed\n");

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toMatch(/^ERROR: packages\/components\/broken\.yaml\n {2}YAML parse error: \S/);
  });

  it.each([
    ["is missing a required key", "id: chart\nfields: {visible: {type: boolean}}\n"],
    ["declares an unknown type", definition("chart", { visible: { type: "bool" as never } })],
    ["is empty", ""],
  ])("fails a definition that %s", (_name, content) => {
    write("packages/components/bad.yaml", content);

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toMatch(
      /^ERROR: packages\/components\/bad\.yaml\n {2}Not a valid component definition: \S/
    );
  });

  it("fails two files with the same id", () => {
    writeDefinition("a/chart.yaml", { visible: { type: "boolean" } });
    writeDefinition("b/chart.yaml", { visible: { type: "boolean" } });

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain(
      "DUPLICATE COMPONENT ID: chart\n" +
        "  Defined in: packages/components/a/chart.yaml, packages/components/b/chart.yaml\n"
    );
  });
});

describe("reporting", () => {
  it("reports every problem in one run", () => {
    write("packages/components/broken.yaml", "{unclosed");
    writeDefinition("chart.yaml", { visible: { type: "boolean" }, size: { type: "number" } });
    writeRule("cohort/a.yaml", '{visible: null, size: "7", colour: red}');
    writeRule("cohort/b.yaml", "{visible: no}", "r2", "risk-warning");

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toContain("ERROR: packages/components/broken.yaml\n");
    expect(stderr).toContain("  Field: visible = null\n");
    expect(stderr).toContain('  Field: size = "7"\n');
    expect(stderr).toContain("UNDECLARED FIELD: rules/cohort/a.yaml\n");
    expect(stderr).toContain('  Field: visible = "no"\n');
    expect(stderr).toContain("check-field-values: 5 problem(s) found across 2 rule file(s).");
  });

  it("fails a rule file that cannot be parsed", () => {
    write("rules/cohort/a.yaml", "rules: [unclosed\n");

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stderr).toMatch(/^ERROR: rules\/cohort\/a\.yaml\n {2}YAML parse error: \S/);
  });

  it("exits 0 when rules/ is missing", () => {
    expect(runCheck()).toEqual({
      code: 0,
      stdout: "check-field-values: no rules/ directory found \u2014 nothing to check.\n",
      stderr: "",
    });
  });
});
