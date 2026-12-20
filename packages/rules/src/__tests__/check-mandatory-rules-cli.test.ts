/**
 * End-to-end tests for the mandatory-rule check command (issue #28).
 *
 * The package is compiled once, exactly as `pnpm run check-rules` does, into a
 * temporary directory that mirrors the repo layout (packages/rules/dist). Each
 * test fills that temporary repo's rules/ directory and runs the command as a
 * child process, so exit codes, output streams and the location of the repo
 * root are all real. The repo's own rules/ directory is never touched.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "mandatory-rules-"));
  const tempPackage = join(repo, "packages", "rules");
  mkdirSync(tempPackage, { recursive: true });
  writeFileSync(join(tempPackage, "package.json"), '{"type":"module"}');
  symlinkSync(join(PACKAGE_DIR, "node_modules"), join(tempPackage, "node_modules"));
  execFileSync(
    process.execPath,
    [
      join(PACKAGE_DIR, "node_modules", "typescript", "bin", "tsc"),
      "--project",
      join(PACKAGE_DIR, "tsconfig.json"),
      "--outDir",
      join(tempPackage, "dist"),
    ],
    { stdio: "pipe" }
  );
}, 60_000);

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(repo, "rules"), { recursive: true, force: true });
});

function writeRule(path: string, content: string): void {
  const full = join(repo, "rules", path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function runCheck() {
  const result = spawnSync(
    process.execPath,
    [join(repo, "packages", "rules", "dist", "check-mandatory-rules-cli.js")],
    { cwd: tmpdir(), encoding: "utf8" }
  );
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const CLEAN = "id: ok\ntarget_component: fee-disclosure\nset: {visible: true}\n";
const HIDES_FEES = "id: hide-fees\ntarget_component: fee-disclosure\nset: {visible: false}\n";
const HIDES_FEES_BLOCK =
  "  Rule: hide-fees\n" +
  "  Component: fee-disclosure (never-hide)\n" +
  "  Field: visible = false\n";

describe("check-rules command: exit 0", () => {
  it("reports the number of files checked when all are clean", () => {
    writeRule("regulatory/a.yaml", CLEAN);
    writeRule("cohort/nested/b.yml", CLEAN);

    expect(runCheck()).toEqual({
      code: 0,
      stdout: "\u2713 Mandatory-rule check passed (2 rule files checked)\n",
      stderr: "",
    });
  });

  it("uses the singular for one file", () => {
    writeRule("a.yaml", CLEAN);

    expect(runCheck()).toEqual({
      code: 0,
      stdout: "\u2713 Mandatory-rule check passed (1 rule file checked)\n",
      stderr: "",
    });
  });

  it("says so when rules/ is missing", () => {
    expect(runCheck()).toEqual({
      code: 0,
      stdout: "check-mandatory-rules: no rules/ directory found \u2014 nothing to check.\n",
      stderr: "",
    });
  });

  it("says so when rules/ has no YAML files", () => {
    writeRule("cohort/notes.txt", HIDES_FEES);

    expect(runCheck()).toEqual({
      code: 0,
      stdout:
        "check-mandatory-rules: no YAML files found under rules/ \u2014 nothing to check.\n",
      stderr: "",
    });
  });
});

describe("check-rules command: exit 1", () => {
  it("reports violations in nested, bare-rule and rules-array files", () => {
    writeRule("cohort/nested/bare.yml", HIDES_FEES);
    writeRule(
      "cohort/z.yaml",
      "rules:\n" +
        "  - target_component: risk-warning\n    set: {min_size: 0, position: off-screen}\n" +
        "  - id: chart\n    target_component: performance-chart\n    set: {visible: false}\n"
    );

    expect(runCheck()).toEqual({
      code: 1,
      stdout: "",
      stderr:
        `VIOLATION: rules/cohort/nested/bare.yml\n${HIDES_FEES_BLOCK}` +
        "VIOLATION: rules/cohort/z.yaml\n" +
        "  Rule: (unknown)\n" +
        "  Component: risk-warning (never-hide)\n" +
        "  Field: min_size = 0\n" +
        "VIOLATION: rules/cohort/z.yaml\n" +
        "  Rule: (unknown)\n" +
        "  Component: risk-warning (never-hide)\n" +
        '  Field: position = "off-screen"\n' +
        "\ncheck-mandatory-rules: 3 violation(s) found across 2 file(s).\n",
    });
  });

  it("fails on a YAML parse error alone", () => {
    writeRule("broken.yaml", "rules: [unclosed\n");

    const { code, stdout, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^ERROR: rules\/broken\.yaml\n {2}YAML parse error: \S/);
    expect(stderr).toMatch(
      /\n\ncheck-mandatory-rules: 1 violation\(s\) found across 1 file\(s\)\.\n$/
    );
  });

  it("still checks the remaining files after a YAML parse error", () => {
    writeRule("a-broken.yaml", "rules: [unclosed\n");
    writeRule("b-hides-fees.yaml", HIDES_FEES);

    const { code, stdout, stderr } = runCheck();

    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("ERROR: rules/a-broken.yaml\n");
    expect(stderr).toContain(`VIOLATION: rules/b-hides-fees.yaml\n${HIDES_FEES_BLOCK}`);
    expect(stderr).toContain("2 violation(s) found across 2 file(s).");
  });

  it.each([
    "fee-disclosure",
    "risk-warning",
    "capital-at-risk-notice",
    "cost-and-charges-summary",
  ])("rejects every way of hiding or demoting %s", (component) => {
    const settings: Array<[field: string, value: string]> = [
      ["visible", "false"],
      ["min_size", "0"],
      ["min_size", "null"],
      ["position", '"hidden"'],
      ["position", '"off-screen"'],
    ];
    settings.forEach(([field, value], i) =>
      writeRule(
        `${i}.yaml`,
        `id: r${i}\ntarget_component: ${component}\nset: {${field}: ${value}}\n`
      )
    );

    const { code, stderr } = runCheck();

    expect(code).toBe(1);
    settings.forEach(([field, value], i) =>
      expect(stderr).toContain(
        `VIOLATION: rules/${i}.yaml\n  Rule: r${i}\n` +
          `  Component: ${component} (never-hide)\n  Field: ${field} = ${value}\n`
      )
    );
    expect(stderr).toContain("5 violation(s) found across 5 file(s).");
  });
});
