/**
 * Tests for the layer-directory check (issue #46, ADR 0001 test 7).
 *
 * Each test fills a temporary repo's rules/ directory. The real command is
 * tested in check-rules-command.test.ts.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runLayerDirectoryCheck } from "../check-layer-directories.js";

const LAYERS = ["regulatory", "firm", "product", "cohort", "client"];

let repo: string;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "layer-directories-"));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(repo, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  const full = join(repo, "rules", path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function ruleFile(...rules: Array<[id: string, layer: string]>): string {
  return (
    "rules:\n" +
    rules
      .map(
        ([id, layer]) =>
          `  - {id: ${id}, layer: ${layer}, target_component: chart, set: {visible: true}}\n`
      )
      .join("")
  );
}

function runCheck() {
  const lines = { stdout: "", stderr: "" };
  vi.spyOn(console, "log").mockImplementation((line) => void (lines.stdout += `${line}\n`));
  vi.spyOn(console, "error").mockImplementation((line) => void (lines.stderr += `${line}\n`));
  const code = runLayerDirectoryCheck(repo);
  return { code, ...lines };
}

function mismatch(file: string, id: string, declared: string, directory: string): string {
  return (
    `LAYER MISMATCH: rules/${file}\n` +
    `  Rule: ${id}\n` +
    `  Declared layer: ${declared}\n` +
    `  Directory layer: ${directory}\n`
  );
}

const passed = (files: string) => ({
  code: 0,
  stdout: `\u2713 Layer-directory check passed (${files} checked)\n`,
  stderr: "",
});

const failed = (details: string, problems: number, files: number) => ({
  code: 1,
  stdout: "",
  stderr:
    details +
    `\ncheck-layer-directories: ${problems} problem(s) found across ${files} file(s).\n`,
});

describe("declared layer against directory layer", () => {
  const combinations = LAYERS.flatMap((directory) =>
    LAYERS.map((declared) => ({ directory, declared }))
  );

  it.each(combinations.filter((c) => c.directory === c.declared))(
    "passes layer: $declared in rules/$directory/",
    ({ directory, declared }) => {
      write(`${directory}/a.yaml`, ruleFile(["r1", declared]));

      expect(runCheck()).toEqual(passed("1 rule file"));
    }
  );

  it.each(combinations.filter((c) => c.directory !== c.declared))(
    "fails layer: $declared in rules/$directory/",
    ({ directory, declared }) => {
      write(`${directory}/a.yaml`, ruleFile(["r1", declared]));

      expect(runCheck()).toEqual(
        failed(mismatch(`${directory}/a.yaml`, "r1", declared, directory), 1, 1)
      );
    }
  );

  it("fails a layer name that does not exist", () => {
    write("cohort/a.yaml", ruleFile(["r1", "compliance"]));

    expect(runCheck()).toEqual(failed(mismatch("cohort/a.yaml", "r1", "compliance", "cohort"), 1, 1));
  });
});

describe("nested files belong to the first directory below rules/", () => {
  it("passes nested files that declare that layer", () => {
    write("cohort/retiree/uk/a.yml", ruleFile(["r1", "cohort"], ["r2", "cohort"]));
    write("cohort/regulatory/b.yaml", ruleFile(["r3", "cohort"]));

    expect(runCheck()).toEqual(passed("2 rule files"));
  });

  it("fails a nested file that declares another layer", () => {
    write("cohort/retiree/uk/a.yml", ruleFile(["r1", "firm"]));

    expect(runCheck()).toEqual(
      failed(mismatch("cohort/retiree/uk/a.yml", "r1", "firm", "cohort"), 1, 1)
    );
  });

  it("treats rules/cohort/regulatory/ as cohort", () => {
    write("cohort/regulatory/a.yaml", ruleFile(["r1", "regulatory"]));

    expect(runCheck()).toEqual(
      failed(mismatch("cohort/regulatory/a.yaml", "r1", "regulatory", "cohort"), 1, 1)
    );
  });
});

describe("misplaced files", () => {
  it.each(
    ["a.yaml", "compliance/a.yaml", "Regulatory/a.yaml", "compliance/regulatory/a.yaml"].flatMap(
      (file) => LAYERS.map((layer) => ({ file, layer }))
    )
  )("fails rules/$file declaring layer: $layer", ({ file, layer }) => {
    write(file, ruleFile(["r1", layer]));

    expect(runCheck()).toEqual(
      failed(
        `MISPLACED FILE: rules/${file}\n` +
          "  Rule files must be in one of: rules/regulatory/, rules/firm/, " +
          "rules/product/, rules/cohort/, rules/client/\n",
        1,
        1
      )
    );
  });
});

describe("files that cannot be checked", () => {
  it("fails a file that cannot be parsed", () => {
    write("cohort/a.yaml", "rules: [unclosed\n");

    const { code, stdout, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^ERROR: rules\/cohort\/a\.yaml\n {2}YAML parse error: \S/);
  });

  it.each([
    ["an empty file", ""],
    ["a bare rule", "id: r1\nlayer: cohort\n"],
    ["rules that is not a list", "rules: {layer: cohort}\n"],
    ["a top-level list", "- {id: r1, layer: cohort}\n"],
  ])("fails %s", (_name, content) => {
    write("cohort/a.yaml", content);

    expect(runCheck()).toEqual(
      failed('ERROR: rules/cohort/a.yaml\n  No "rules" list found.\n', 1, 1)
    );
  });

  it.each([
    ["a missing layer", "{id: r2}", "r2"],
    ["a null layer", "{id: r2, layer: null}", "r2"],
    ["a list as the layer", "{id: r2, layer: [cohort]}", "r2"],
    ["a rule that is not a map", "cohort", "(no id, number 2 in the file)"],
    ["an empty rule", "", "(no id, number 2 in the file)"],
  ])("fails %s", (_name, rule, label) => {
    write("cohort/a.yaml", `rules:\n  - {id: r1, layer: cohort}\n  - ${rule}\n`);

    expect(runCheck()).toEqual(
      failed(`ERROR: rules/cohort/a.yaml\n  Rule: ${label}\n  No readable layer.\n`, 1, 1)
    );
  });
});

describe("reporting", () => {
  it("reports every problem in one run", () => {
    write("cohort/a.yaml", ruleFile(["r1", "regulatory"], ["ok", "cohort"], ["r2", "firm"]));
    write("firm/b.yaml", ruleFile(["r3", "client"]));
    write("product/c.yaml", ruleFile(["ok2", "product"]));

    expect(runCheck()).toEqual(
      failed(
        mismatch("cohort/a.yaml", "r1", "regulatory", "cohort") +
          mismatch("cohort/a.yaml", "r2", "firm", "cohort") +
          mismatch("firm/b.yaml", "r3", "client", "firm"),
        3,
        3
      )
    );
  });

  it("exits 0 when rules/ is missing", () => {
    expect(runCheck()).toEqual({
      code: 0,
      stdout: "check-layer-directories: no rules/ directory found \u2014 nothing to check.\n",
      stderr: "",
    });
  });

  it("exits 0 when rules/ has no YAML files", () => {
    write("notes.txt", "not a rule");

    expect(runCheck()).toEqual({
      code: 0,
      stdout: "check-layer-directories: no YAML files found under rules/ \u2014 nothing to check.\n",
      stderr: "",
    });
  });
});
