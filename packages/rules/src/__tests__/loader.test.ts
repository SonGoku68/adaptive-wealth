import { describe, it, expect } from "vitest";
import {
  buildRuleStore,
  DuplicateRuleIdError,
  UnknownComponentError,
  validateRuleFileObject,
} from "../loader.js";
import { validateComponentDefinition } from "../validator.js";
import { ComponentDefinition, VisibilitySynonymError } from "../types.js";

const testComponents: Record<string, ComponentDefinition> = {
  "my-component": {
    id: "my-component",
    label: "My Component",
    atomic_level: "atom",
    fields: {
      visible: { type: "boolean", default: true },
      size: { type: "enum", enum_values: ["small", "medium", "large"], default: "medium" },
    },
  },
};

describe("loader", () => {
  // Test 27: rule-load-rejects-duplicate-ids
  it("rule-load-rejects-duplicate-ids — same id in two files throws DuplicateRuleIdError", () => {
    const file1 = {
      raw: {
        rules: [
          {
            id: "duplicate-rule",
            layer: "firm",
            target_component: "my-component",
            set: { visible: true },
          },
        ],
      },
      source: "rules/firm/file1.yaml",
      directoryLayer: "firm" as const,
    };
    const file2 = {
      raw: {
        rules: [
          {
            id: "duplicate-rule", // same id
            layer: "cohort",
            target_component: "my-component",
            set: { visible: false },
          },
        ],
      },
      source: "rules/cohort/file2.yaml",
      directoryLayer: "cohort" as const,
    };

    expect(() =>
      buildRuleStore(testComponents, [file1, file2])
    ).toThrow(DuplicateRuleIdError);
  });

  // Test 28: rule-load-rejects-unknown-component
  it("rule-load-rejects-unknown-component — rule targeting unknown component throws UnknownComponentError", () => {
    const file = {
      raw: {
        rules: [
          {
            id: "orphan-rule",
            layer: "firm",
            target_component: "nonexistent-component",
            set: { visible: true },
          },
        ],
      },
      source: "rules/firm/orphan.yaml",
      directoryLayer: "firm" as const,
    };

    expect(() =>
      buildRuleStore(testComponents, [file])
    ).toThrow(UnknownComponentError);
  });

  // Synonym rejection tests
  it("component definition with field named 'hidden' throws VisibilitySynonymError", () => {
    const raw = {
      id: "bad-component",
      label: "Bad Component",
      atomic_level: "atom",
      fields: {
        hidden: { type: "boolean", default: false },
      },
    };
    expect(() => validateComponentDefinition(raw)).toThrow(VisibilitySynonymError);
  });

  it("rule with set key 'show' throws VisibilitySynonymError", () => {
    const file = {
      raw: {
        rules: [
          {
            id: "synonym-rule",
            layer: "firm",
            target_component: "my-component",
            set: { show: true },
          },
        ],
      },
      source: "rules/firm/synonym.yaml",
      directoryLayer: "firm" as const,
    };
    expect(() =>
      buildRuleStore(testComponents, [file])
    ).toThrow(VisibilitySynonymError);
  });

  it("builds a valid rule store from multiple files", () => {
    const file1 = {
      raw: {
        rules: [
          {
            id: "rule-a",
            layer: "firm",
            target_component: "my-component",
            set: { visible: true },
          },
        ],
      },
      source: "rules/firm/file1.yaml",
      directoryLayer: "firm" as const,
    };
    const file2 = {
      raw: {
        rules: [
          {
            id: "rule-b",
            layer: "cohort",
            target_component: "my-component",
            set: { visible: false },
          },
        ],
      },
      source: "rules/cohort/file2.yaml",
      directoryLayer: "cohort" as const,
    };

    const store = buildRuleStore(testComponents, [file1, file2]);
    expect(store.rules).toHaveLength(2);
    expect(store.components["my-component"]).toBeDefined();
  });
});
