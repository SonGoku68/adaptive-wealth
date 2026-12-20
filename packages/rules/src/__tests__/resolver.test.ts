import { describe, it, expect } from "vitest";
import { resolve, NeverHideViolation } from "../resolver.js";
import { RuleStore } from "../types.js";

// Base component used in most resolver tests
const baseComponent = {
  id: "widget",
  label: "Widget",
  atomic_level: "organism" as const,
  fields: {
    visible: { type: "boolean" as const, default: true },
    expanded: { type: "boolean" as const, default: false },
    size: { type: "string" as const, default: "medium" },
  },
};

function makeStore(overrides?: Partial<typeof baseComponent>): RuleStore {
  const component = { ...baseComponent, ...overrides };
  return {
    components: { widget: component },
    rules: [],
  };
}

// Test 8: resolver-higher-layer-wins
// Higher-priority layers win via locking. A locked field from a higher layer
// cannot be overridden by a lower layer. This covers the layer precedence guarantee.
describe("resolver-higher-layer-wins", () => {
  it("firm rule with lock wins over cohort rule for same field (layer precedence via lock)", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { visible: true },
          lock: ["visible"],
        },
        {
          id: "cohort-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { visible: false },
        },
      ],
    };

    const result = resolve("widget", { cohort: "growth-investor" }, store);
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.fields.visible.winning_rule?.id).toBe("firm-rule");
    expect(result.fields.visible.winning_rule?.layer).toBe("firm");
    // cohort rule is blocked because visible is locked by firm
    expect(result.fields.visible.blocked_by_lock).toContain("cohort-rule");
  });

  it("without a lock, lower-priority layer (cohort) can override higher-priority layer (firm) for unlocked fields", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-expanded-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { expanded: false },
          // no lock — cohort may override
        },
        {
          id: "cohort-expanded-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { expanded: true },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    // Cohort overrides firm because firm did not lock the field
    expect(result.resolved_fields.expanded).toBe(true);
    expect(result.fields.expanded.winning_rule?.id).toBe("cohort-expanded-rule");
    expect(result.fields.expanded.overridden_rules).toContain("firm-expanded-rule");
  });
});

// Test 9: resolver-lock-blocks-lower-layer
describe("resolver-lock-blocks-lower-layer", () => {
  it("cohort rule is blocked by firm lock on visible", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-lock-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { visible: true },
          lock: ["visible"],
        },
        {
          id: "cohort-override-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { visible: false },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.fields.visible.blocked_by_lock).toContain("cohort-override-rule");
  });
});

// Test 10: resolver-lock-does-not-affect-unlocked-fields
describe("resolver-lock-does-not-affect-unlocked-fields", () => {
  it("cohort rule can still set expanded even when visible is locked", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-lock-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { visible: true },
          lock: ["visible"],
        },
        {
          id: "cohort-override-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { visible: false, expanded: true },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.resolved_fields.expanded).toBe(true);
    expect(result.fields.visible.blocked_by_lock).toContain("cohort-override-rule");
    expect(result.fields.expanded.winning_rule?.id).toBe("cohort-override-rule");
  });
});

// Test 11: resolver-applies-to-filters-by-context
describe("resolver-applies-to-filters-by-context", () => {
  it("growth-investor rule is not applied for cautious-retiree context", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "growth-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor" },
          set: { visible: false },
        },
      ],
    };

    const result = resolve("widget", { cohort: "cautious-retiree" }, store);
    // Rule is filtered out; visible falls back to default
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.fields.visible.source).toBe("default");
  });
});

// Test 12: resolver-no-applies-to-matches-all
describe("resolver-no-applies-to-matches-all", () => {
  it("rule without applies_to matches all contexts", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "universal-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { expanded: true },
        },
      ],
    };

    const result1 = resolve("widget", { cohort: "cautious-retiree" }, store);
    const result2 = resolve("widget", { cohort: "growth-investor" }, store);
    const result3 = resolve("widget", {}, store);

    expect(result1.resolved_fields.expanded).toBe(true);
    expect(result2.resolved_fields.expanded).toBe(true);
    expect(result3.resolved_fields.expanded).toBe(true);
  });
});

// Test 13: resolver-tie-break-by-scope
describe("resolver-tie-break-by-scope", () => {
  it("rule with more applies_to conditions (narrower scope) wins", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "broad-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor" }, // 1 condition
          set: { size: "small" },
        },
        {
          id: "narrow-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor", "product.type": "fund" }, // 2 conditions
          set: { size: "large" },
        },
      ],
    };

    const result = resolve(
      "widget",
      { cohort: "growth-investor", "product.type": "fund" },
      store
    );
    expect(result.resolved_fields.size).toBe("large");
    expect(result.fields.size.winning_rule?.id).toBe("narrow-rule");
  });
});

// Test 14: resolver-tie-break-by-version
describe("resolver-tie-break-by-version", () => {
  it("higher version wins when scope is equal", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "old-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor" },
          set: { size: "small" },
        },
        {
          id: "new-rule",
          layer: "cohort",
          target_component: "widget",
          version: 2,
          applies_to: { cohort: "growth-investor" },
          set: { size: "large" },
        },
      ],
    };

    const result = resolve("widget", { cohort: "growth-investor" }, store);
    expect(result.resolved_fields.size).toBe("large");
    expect(result.fields.size.winning_rule?.id).toBe("new-rule");
  });
});

// Test 15: resolver-tie-break-by-rule-id
describe("resolver-tie-break-by-rule-id", () => {
  it("lexicographically smaller id wins when scope and version are equal", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "z-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor" },
          set: { size: "small" },
        },
        {
          id: "a-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { cohort: "growth-investor" },
          set: { size: "large" },
        },
      ],
    };

    const result = resolve("widget", { cohort: "growth-investor" }, store);
    expect(result.fields.size.winning_rule?.id).toBe("a-rule");
  });
});

// Test 16: resolver-applies-to-comparison-object
describe("resolver-applies-to-comparison-object", () => {
  it("comparison object > 3 applies when value is 4", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "behaviour-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          applies_to: { "behaviour.opened_fee_detail": { ">": 3 } },
          set: { expanded: true },
        },
      ],
    };

    const result4 = resolve("widget", { "behaviour.opened_fee_detail": 4 }, store);
    expect(result4.resolved_fields.expanded).toBe(true);

    const result2 = resolve("widget", { "behaviour.opened_fee_detail": 2 }, store);
    expect(result2.resolved_fields.expanded).toBe(false); // falls back to default
    expect(result2.fields.expanded.source).toBe("default");
  });
});

// Test 17: resolver-default-applied-when-no-rule
describe("resolver-default-applied-when-no-rule", () => {
  it("field uses component default when no rule sets it", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [],
    };

    const result = resolve("widget", {}, store);
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.fields.visible.source).toBe("default");
    expect(result.fields.expanded.source).toBe("default");
  });
});

// Test 18: resolver-decision-log-shape
describe("resolver-decision-log-shape", () => {
  it("ComponentDecision has correct shape", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "shape-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { visible: true },
        },
      ],
    };

    const result = resolve("widget", {}, store);

    expect(result).toHaveProperty("component_id");
    expect(result).toHaveProperty("resolved_fields");
    expect(result).toHaveProperty("fields");

    expect(typeof result.component_id).toBe("string");
    expect(typeof result.resolved_fields).toBe("object");
    expect(typeof result.fields).toBe("object");

    for (const fieldDecision of Object.values(result.fields)) {
      expect(fieldDecision).toHaveProperty("value");
      expect(fieldDecision).toHaveProperty("overridden_rules");
      expect(fieldDecision).toHaveProperty("blocked_by_lock");
      expect(Array.isArray(fieldDecision.overridden_rules)).toBe(true);
      expect(Array.isArray(fieldDecision.blocked_by_lock)).toBe(true);
    }

    // The rule-set field should have winning_rule
    const visibleDecision = result.fields.visible;
    expect(visibleDecision.winning_rule).toBeDefined();
    expect(visibleDecision.winning_rule?.id).toBe("shape-rule");
    expect(visibleDecision.winning_rule?.layer).toBe("firm");
    expect(typeof visibleDecision.winning_rule?.version).toBe("number");
    expect(typeof visibleDecision.winning_rule?.locked).toBe("boolean");
  });
});

// Test 19: resolver-decision-log-records-overridden-rules
// When a lower-priority layer's rule is superseded because a lower-layer rule
// overrides an unlocked field set by a higher layer, the higher-layer rule id
// appears in overridden_rules of the final winner.
describe("resolver-decision-log-records-overridden-rules", () => {
  it("higher-layer rule id appears in overridden_rules of the lower-layer winner for unlocked fields", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-expanded-default",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { expanded: false }, // no lock — cohort can override
        },
        {
          id: "cohort-expanded-override",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { expanded: true },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    // Cohort overrides firm for unlocked fields; firm rule id appears in overridden_rules
    expect(result.resolved_fields.expanded).toBe(true);
    expect(result.fields.expanded.winning_rule?.id).toBe("cohort-expanded-override");
    expect(result.fields.expanded.overridden_rules).toContain("firm-expanded-default");
  });
});

// Test 21: never-hide-resolver-safety-net
describe("never-hide-resolver-safety-net", () => {
  it("resolver throws NeverHideViolation if visible: false reaches it on a never-hide component", () => {
    const neverHideComponent = {
      id: "fee-disclosure",
      label: "Fee Disclosure",
      atomic_level: "organism" as const,
      never_hide: true,
      fields: {
        visible: { type: "boolean" as const, default: true },
        expanded: { type: "boolean" as const, default: false },
      },
    };

    const store: RuleStore = {
      components: { "fee-disclosure": neverHideComponent },
      rules: [
        // This rule bypasses the storage gate (simulating the safety net test)
        {
          id: "bad-rule",
          layer: "cohort",
          target_component: "fee-disclosure",
          version: 1,
          set: { visible: false },
        },
      ],
    };

    expect(() =>
      resolve("fee-disclosure", { cohort: "cautious-retiree" }, store)
    ).toThrow(NeverHideViolation);
  });
});

// Test 29: resolver-unlocked-cohort-overrides-firm
describe("resolver-unlocked-cohort-overrides-firm", () => {
  it("cohort rule overrides firm rule for unlocked field, firm rule id in overridden_rules", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "firm-size-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { size: "small" },
          // no lock — cohort may override
        },
        {
          id: "cohort-size-rule",
          layer: "cohort",
          target_component: "widget",
          version: 1,
          set: { size: "large" },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    expect(result.resolved_fields.size).toBe("large");
    expect(result.fields.size.winning_rule?.id).toBe("cohort-size-rule");
    expect(result.fields.size.overridden_rules).toContain("firm-size-rule");
  });
});

// Test 30: resolver-regulatory-implicit-lock
describe("resolver-regulatory-implicit-lock", () => {
  it("regulatory rule without lock declaration blocks firm rule, firm rule id in blocked_by_lock", () => {
    const store: RuleStore = {
      components: { widget: baseComponent },
      rules: [
        {
          id: "regulatory-visible-rule",
          layer: "regulatory",
          target_component: "widget",
          version: 1,
          set: { visible: true },
          // no lock declaration — but regulatory layer is auto-locked
        },
        {
          id: "firm-visible-rule",
          layer: "firm",
          target_component: "widget",
          version: 1,
          set: { visible: false },
        },
      ],
    };

    const result = resolve("widget", {}, store);
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.fields.visible.winning_rule?.id).toBe("regulatory-visible-rule");
    expect(result.fields.visible.blocked_by_lock).toContain("firm-visible-rule");
  });
});

// Test 22: never-hide-other-fields-unaffected
describe("never-hide-other-fields-unaffected", () => {
  it("rule setting expanded on never-hide component is accepted without touching visible", () => {
    const neverHideComponent = {
      id: "fee-disclosure",
      label: "Fee Disclosure",
      atomic_level: "organism" as const,
      never_hide: true,
      fields: {
        visible: { type: "boolean" as const, default: true },
        expanded: { type: "boolean" as const, default: false },
      },
    };

    const store: RuleStore = {
      components: { "fee-disclosure": neverHideComponent },
      rules: [
        {
          id: "expand-rule",
          layer: "cohort",
          target_component: "fee-disclosure",
          version: 1,
          set: { expanded: true },
        },
      ],
    };

    const result = resolve("fee-disclosure", {}, store);
    expect(result.resolved_fields.visible).toBe(true); // from default
    expect(result.resolved_fields.expanded).toBe(true); // from rule
  });
});
