import { describe, it, expect } from "vitest";
import {
  validateRuleFileObject,
  RuleValidationError,
  LockSetCoherenceError,
  UndeclaredFieldError,
  OutOfEnumError,
  LayerMismatchError,
} from "../loader.js";
import { ComponentDefinition } from "../types.js";

// A simple component registry for testing
const testComponents: Record<string, ComponentDefinition> = {
  "my-component": {
    id: "my-component",
    label: "My Component",
    atomic_level: "atom",
    fields: {
      visible: { type: "boolean", default: true },
      size: { type: "enum", enum_values: ["small", "medium", "large"], default: "medium" },
      title: { type: "string" },
    },
  },
};

describe("rule schema validation", () => {
  // Test 4: rule-schema-valid-minimal
  it("rule-schema-valid-minimal — minimal rule passes schema validation", () => {
    const raw = {
      rules: [
        {
          id: "my-rule",
          layer: "firm",
          target_component: "my-component",
          set: { visible: true },
        },
      ],
    };
    const rules = validateRuleFileObject(raw, "test", "firm", testComponents);
    expect(rules).toHaveLength(1);
    expect(rules[0].id).toBe("my-rule");
  });

  // Test 5: rule-schema-rejects-lock-without-set-key
  it("rule-schema-rejects-lock-without-set-key — lock field not in set throws", () => {
    const raw = {
      rules: [
        {
          id: "bad-lock-rule",
          layer: "firm",
          target_component: "my-component",
          set: { title: "Hello" },
          lock: ["visible"], // visible not in set
        },
      ],
    };
    expect(() =>
      validateRuleFileObject(raw, "test", "firm", testComponents)
    ).toThrow(LockSetCoherenceError);
  });

  // Test 6: rule-schema-rejects-unknown-layer
  it("rule-schema-rejects-unknown-layer — layer: session fails enum validation", () => {
    const raw = {
      rules: [
        {
          id: "session-rule",
          layer: "session",
          target_component: "my-component",
          set: { visible: true },
        },
      ],
    };
    expect(() =>
      // We pass "firm" as directory layer — the JSON Schema check fires first
      validateRuleFileObject(raw, "test", "firm" as never, testComponents)
    ).toThrow(RuleValidationError);
  });

  // Test 7: layer-directory-mismatch-rejected
  it("layer-directory-mismatch-rejected — regulatory rule in cohort directory throws LayerMismatchError", () => {
    const raw = {
      rules: [
        {
          id: "mismatch-rule",
          layer: "regulatory",
          target_component: "my-component",
          set: { visible: true },
        },
      ],
    };
    expect(() =>
      validateRuleFileObject(raw, "rules/cohort/mismatch.yaml", "cohort", testComponents)
    ).toThrow(LayerMismatchError);
  });

  // Test 25: rule-schema-rejects-undeclared-field
  it("rule-schema-rejects-undeclared-field — rule sets undeclared field", () => {
    const raw = {
      rules: [
        {
          id: "undeclared-field-rule",
          layer: "firm",
          target_component: "my-component",
          set: { nonexistent_field: "value" },
        },
      ],
    };
    expect(() =>
      validateRuleFileObject(raw, "test", "firm", testComponents)
    ).toThrow(UndeclaredFieldError);
  });

  // Test 26: rule-schema-rejects-out-of-enum
  it("rule-schema-rejects-out-of-enum — rule sets enum field to invalid value", () => {
    const raw = {
      rules: [
        {
          id: "out-of-enum-rule",
          layer: "firm",
          target_component: "my-component",
          set: { size: "xlarge" }, // not in enum_values
        },
      ],
    };
    expect(() =>
      validateRuleFileObject(raw, "test", "firm", testComponents)
    ).toThrow(OutOfEnumError);
  });
});
