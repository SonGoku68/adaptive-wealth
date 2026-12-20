/**
 * End-to-end tests for `pnpm run check-rules`, the exact command CI runs
 * (issue #46).
 *
 * The command runs in a temporary copy of the repo, so invalid rules never
 * enter the real rules/ directory and the package.json scripts are tested too.
 */

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const COPIED_PATHS = [
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  "tsconfig.json",
  "packages/rules/package.json",
  "packages/rules/tsconfig.json",
  "packages/rules/schemas",
  "packages/rules/src",
];
const TIMEOUT_MS = 60_000;

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "check-rules-"));
  for (const path of COPIED_PATHS) {
    cpSync(join(REPO_ROOT, path), join(repo, path), { recursive: true });
  }
  symlinkSync(
    join(REPO_ROOT, "packages/rules/node_modules"),
    join(repo, "packages/rules/node_modules")
  );
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(repo, "rules"), { recursive: true, force: true });
});

function writeRule(path: string, layer: string, visible = true): void {
  const full = join(repo, "rules", path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(
    full,
    `rules:
  - id: test-rule
    layer: ${layer}
    target_component: fee-disclosure
    version: 1
    applies_to: {}
    set:
      visible: ${visible}
`
  );
}

function runCheckRules() {
  // Without this setting pnpm can reinstall, which would rewrite the real
  // node_modules through the link.
  const result = spawnSync(
    "pnpm",
    ["--config.verify-deps-before-run=false", "run", "check-rules"],
    { cwd: repo, encoding: "utf8" }
  );
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("pnpm run check-rules", () => {
  it(
    "fails on a layer: regulatory rule in rules/cohort/",
    () => {
      writeRule("cohort/mislabelled.yaml", "regulatory");

      const { code, stderr } = runCheckRules();

      expect(stderr).toContain(
        "LAYER MISMATCH: rules/cohort/mislabelled.yaml\n" +
          "  Rule: test-rule\n" +
          "  Declared layer: regulatory\n" +
          "  Directory layer: cohort\n"
      );
      expect(code).toBe(1);
    },
    TIMEOUT_MS
  );

  it(
    "passes the same rule in rules/regulatory/, and runs both checks",
    () => {
      writeRule("regulatory/correct.yaml", "regulatory");

      const { code, stdout } = runCheckRules();

      expect(stdout).toContain("\u2713 Mandatory-rule check passed (1 rule file checked)\n");
      expect(stdout).toContain("\u2713 Layer-directory check passed (1 rule file checked)\n");
      expect(code).toBe(0);
    },
    TIMEOUT_MS
  );

  it(
    "still fails on a hidden never-hide component in the correct directory",
    () => {
      writeRule("cohort/hides-fees.yaml", "cohort", false);

      const { code, stderr } = runCheckRules();

      expect(stderr).toContain(
        "VIOLATION: rules/cohort/hides-fees.yaml\n" +
          "  Rule: test-rule\n" +
          "  Component: fee-disclosure (never-hide)\n" +
          "  Field: visible = false\n"
      );
      expect(code).toBe(1);
    },
    TIMEOUT_MS
  );
});
