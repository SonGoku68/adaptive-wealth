import { describe, it, expect } from "vitest";
import { validateComponentDefinition } from "../validator.js";
import { ComponentValidationError, NeverHideConfigError } from "../validator.js";

// Minimal valid component for reuse
const minimalValid = {
  id: "my-component",
  label: "My Component",
  atomic_level: "atom",
  fields: {
    visible: { type: "boolean", default: true },
  },
};

describe("component schema validation", () => {
  // Test 1: component-schema-valid-minimal
  it("component-schema-valid-minimal — passes with only required fields", () => {
    const result = validateComponentDefinition(minimalValid);
    expect(result.id).toBe("my-component");
    expect(result.atomic_level).toBe("atom");
  });

  // Test 2: component-schema-rejects-missing-id
  it("component-schema-rejects-missing-id — missing id fails validation", () => {
    const invalid = { label: "No ID", atomic_level: "atom", fields: { visible: { type: "boolean" } } };
    expect(() => validateComponentDefinition(invalid)).toThrow(ComponentValidationError);
    try {
      validateComponentDefinition(invalid);
    } catch (e) {
      expect(e).toBeInstanceOf(ComponentValidationError);
      expect(JSON.stringify((e as ComponentValidationError).errors)).toContain("id");
    }
  });

  // Test 3: component-schema-rejects-invalid-atomic-level
  it("component-schema-rejects-invalid-atomic-level — atomic_level: page fails validation", () => {
    const invalid = { ...minimalValid, atomic_level: "page" };
    expect(() => validateComponentDefinition(invalid)).toThrow(ComponentValidationError);
  });

  // Never-hide list enforcement: never-hide components without never_hide: true fail
  it("NeverHideConfigError thrown when never-hide component omits never_hide: true", () => {
    const feeDisclosure = {
      id: "fee-disclosure",
      label: "Fee Disclosure",
      atomic_level: "organism",
      // never_hide deliberately omitted
      fields: {
        visible: { type: "boolean", default: true },
        expanded: { type: "boolean", default: false },
        position: { type: "enum", enum_values: ["inline", "next-to-price", "footer"], default: "inline" },
        min_size: { type: "enum", enum_values: ["caption", "body", "heading"], default: "body" },
      },
    };
    expect(() => validateComponentDefinition(feeDisclosure)).toThrow(NeverHideConfigError);
  });

  it("valid never-hide component with never_hide: true passes", () => {
    const feeDisclosure = {
      id: "fee-disclosure",
      label: "Fee Disclosure",
      atomic_level: "organism",
      never_hide: true,
      fields: {
        visible: { type: "boolean", default: true },
        expanded: { type: "boolean", default: false },
        position: { type: "enum", enum_values: ["inline", "next-to-price", "footer"], default: "inline" },
        min_size: { type: "enum", enum_values: ["caption", "body", "heading"], default: "body" },
      },
    };
    const result = validateComponentDefinition(feeDisclosure);
    expect(result.never_hide).toBe(true);
  });
});
