/**
 * Tests for the mandatory-rule check logic (issue #14).
 *
 * These tests import the core detection functions directly from
 * src/check-mandatory-rules.ts and exercise them in-process. The command itself
 * is covered by check-mandatory-rules-cli.test.ts.
 *
 * Five cases are covered:
 *   1. visible: false on fee-disclosure         → violation detected
 *   2. min_size: 0 on risk-warning              → violation detected
 *   3. position: "hidden" on capital-at-risk-notice → violation detected
 *   4. visible: false on performance-chart (ordinary component) → NOT flagged
 *   5. A clean rule file                        → no violations (exit-0 semantics)
 */

import { describe, it, expect } from "vitest";
import { checkRule, checkDocument } from "../check-mandatory-rules.js";

// ---------------------------------------------------------------------------
// 1. Visibility violation on a never-hide component
// ---------------------------------------------------------------------------

describe("checkRule — visibility violation on fee-disclosure", () => {
  it("detects visible: false on fee-disclosure as a violation", () => {
    const rule = {
      id: "test-cohort-hide-fees",
      layer: "cohort",
      target_component: "fee-disclosure",
      set: { visible: false },
    };

    const violations = checkRule(rule, "rules/cohort/test-hide-fees.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      ruleId: "test-cohort-hide-fees",
      component: "fee-disclosure",
      field: "visible",
      value: false,
    });
  });
});

// ---------------------------------------------------------------------------
// 2. Demotion violation: min_size: 0 on a never-hide component
// ---------------------------------------------------------------------------

describe("checkRule — min_size demotion on risk-warning", () => {
  it("detects min_size: 0 on risk-warning as a violation", () => {
    const rule = {
      id: "demote-risk-warning",
      layer: "cohort",
      target_component: "risk-warning",
      set: { min_size: 0 },
    };

    const violations = checkRule(rule, "rules/cohort/demote-risk.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      ruleId: "demote-risk-warning",
      component: "risk-warning",
      field: "min_size",
      value: 0,
    });
  });

  it("detects min_size: null on risk-warning as a violation", () => {
    const rule = {
      id: "null-risk-warning",
      layer: "cohort",
      target_component: "risk-warning",
      set: { min_size: null },
    };

    const violations = checkRule(rule, "rules/cohort/null-risk.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe("min_size");
  });
});

// ---------------------------------------------------------------------------
// 3. Demotion violation: position: "hidden" on a never-hide component
// ---------------------------------------------------------------------------

describe("checkRule — position demotion on capital-at-risk-notice", () => {
  it('detects position: "hidden" on capital-at-risk-notice as a violation', () => {
    const rule = {
      id: "hide-capital-risk",
      layer: "product",
      target_component: "capital-at-risk-notice",
      set: { position: "hidden" },
    };

    const violations = checkRule(rule, "rules/product/bad.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      ruleId: "hide-capital-risk",
      component: "capital-at-risk-notice",
      field: "position",
      value: "hidden",
    });
  });

  it('detects position: "off-screen" on cost-and-charges-summary as a violation', () => {
    const rule = {
      id: "offscreen-cost",
      layer: "cohort",
      target_component: "cost-and-charges-summary",
      set: { position: "off-screen" },
    };

    const violations = checkRule(rule, "rules/cohort/bad.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      field: "position",
      value: "off-screen",
    });
  });
});

// ---------------------------------------------------------------------------
// 4. No violation for an ordinary (non-never-hide) component
// ---------------------------------------------------------------------------

describe("checkRule — ordinary component is not flagged", () => {
  it("does NOT flag visible: false on performance-chart", () => {
    const rule = {
      id: "hide-perf-chart",
      layer: "cohort",
      target_component: "performance-chart",
      set: { visible: false },
    };

    const violations = checkRule(rule, "rules/cohort/perf.yaml");

    expect(violations).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 5. Clean rule — no violations
// ---------------------------------------------------------------------------

describe("checkDocument — clean rule file exits clean", () => {
  it("returns no violations for a fully compliant rule file", () => {
    const doc = {
      rules: [
        {
          id: "reg-fee-disclosure-always-visible",
          layer: "regulatory",
          target_component: "fee-disclosure",
          set: { visible: true, position: "next-to-price", min_size: "body" },
          lock: ["visible", "position", "min_size"],
        },
      ],
    };

    const violations = checkDocument(doc, "rules/regulatory/fee-disclosure-always-visible.yaml");

    expect(violations).toHaveLength(0);
  });

  it("returns no violations for a rule file with no never-hide components", () => {
    const doc = {
      rules: [
        {
          id: "hide-chart",
          layer: "cohort",
          target_component: "performance-chart",
          set: { visible: false },
        },
      ],
    };

    const violations = checkDocument(doc, "rules/cohort/chart.yaml");

    expect(violations).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 6. checkDocument handles both {rules:[]} format and bare rule objects
// ---------------------------------------------------------------------------

describe("checkDocument — handles bare rule object (canary format)", () => {
  it("detects violation in a bare rule object (no wrapping rules: array)", () => {
    const doc = {
      id: "test-cohort-hide-fees",
      layer: "cohort",
      target_component: "fee-disclosure",
      set: { visible: false },
    };

    const violations = checkDocument(doc, "rules/cohort/test-hide-fees.yaml");

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      ruleId: "test-cohort-hide-fees",
      component: "fee-disclosure",
      field: "visible",
      value: false,
    });
  });
});
