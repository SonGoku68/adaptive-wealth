import { describe, it, expect } from "vitest";
import { NEVER_HIDE_COMPONENTS } from "../types.js";
import { validateRuleFileObject, NeverHideViolationError } from "../loader.js";
import { ComponentDefinition } from "../types.js";

// Test 23: never-hide-list-is-exhaustive
describe("never-hide-list-is-exhaustive", () => {
  it("exactly the four required component ids have never_hide: true in the list", () => {
    const expected = [
      "fee-disclosure",
      "risk-warning",
      "capital-at-risk-notice",
      "cost-and-charges-summary",
    ];

    expect([...NEVER_HIDE_COMPONENTS].sort()).toEqual(expected.sort());
  });
});

// Test 20: never-hide-rule-storage-rejected
describe("never-hide-rule-storage-rejected", () => {
  it("rule setting visible: false on fee-disclosure is rejected with NeverHideViolationError at storage time", () => {
    const feeDisclosureComponent: ComponentDefinition = {
      id: "fee-disclosure",
      label: "Fee Disclosure",
      atomic_level: "organism",
      never_hide: true,
      fields: {
        visible: { type: "boolean", default: true },
        expanded: { type: "boolean", default: false },
        position: {
          type: "enum",
          enum_values: ["inline", "next-to-price", "footer"],
          default: "inline",
        },
        min_size: {
          type: "enum",
          enum_values: ["caption", "body", "heading"],
          default: "body",
        },
      },
    };

    const components: Record<string, ComponentDefinition> = {
      "fee-disclosure": feeDisclosureComponent,
    };

    const badRule = {
      rules: [
        {
          id: "hide-fee-disclosure",
          layer: "cohort",
          target_component: "fee-disclosure",
          set: { visible: false },
        },
      ],
    };

    expect(() =>
      validateRuleFileObject(badRule, "rules/cohort/bad.yaml", "cohort", components)
    ).toThrow(NeverHideViolationError);

    // Confirm it is specifically a NeverHideViolationError, not some other error
    try {
      validateRuleFileObject(badRule, "rules/cohort/bad.yaml", "cohort", components);
    } catch (e) {
      expect(e).toBeInstanceOf(NeverHideViolationError);
      expect((e as NeverHideViolationError).ruleId).toBe("hide-fee-disclosure");
      expect((e as NeverHideViolationError).componentId).toBe("fee-disclosure");
    }
  });
});
