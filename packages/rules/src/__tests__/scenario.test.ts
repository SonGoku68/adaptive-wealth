import { describe, it, expect } from "vitest";
import { resolve } from "../resolver.js";
import { RuleStore, ComponentDefinition } from "../types.js";

// Test 24: scenario-lock-semantics-non-never-hide
describe("scenario-lock-semantics-non-never-hide", () => {
  it("locks on performance-chart block cohort override for locked fields but allow unlocked", () => {
    const performanceChart: ComponentDefinition = {
      id: "performance-chart",
      label: "Performance Chart",
      atomic_level: "organism",
      never_hide: false,
      fields: {
        visible: { type: "boolean", default: true },
        chart_type: {
          type: "enum",
          enum_values: ["bar", "line", "area"],
          default: "bar",
        },
        time_range: {
          type: "enum",
          enum_values: ["1m", "6m", "1y"],
          default: "6m",
        },
      },
    };

    const store: RuleStore = {
      components: { "performance-chart": performanceChart },
      rules: [
        {
          id: "reg-performance-lock",
          layer: "regulatory",
          target_component: "performance-chart",
          version: 1,
          set: { visible: true, chart_type: "line" },
          lock: ["visible", "chart_type"],
        },
        {
          id: "cohort-growth-chart-override",
          layer: "cohort",
          target_component: "performance-chart",
          version: 1,
          applies_to: { cohort: "growth-investor" },
          set: { visible: false, chart_type: "area", time_range: "1y" },
        },
      ],
    };

    const result = resolve(
      "performance-chart",
      { cohort: "growth-investor" },
      store
    );

    // visible and chart_type are locked by regulatory
    expect(result.resolved_fields.visible).toBe(true);
    expect(result.resolved_fields.chart_type).toBe("line");

    // blocked_by_lock records the cohort rule id for visible
    expect(result.fields.visible.blocked_by_lock).toContain("cohort-growth-chart-override");
    expect(result.fields.chart_type.blocked_by_lock).toContain("cohort-growth-chart-override");

    // time_range is not locked — cohort may freely set it
    expect(result.resolved_fields.time_range).toBe("1y");
    expect(result.fields.time_range.winning_rule?.id).toBe("cohort-growth-chart-override");
  });
});

// Worked example from ADR: fee-disclosure with cautious-retiree cohort
describe("adr-worked-example-fee-disclosure", () => {
  it("produces the exact resolved_fields and decision log from the ADR example", () => {
    const feeDisclosure: ComponentDefinition = {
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

    const store: RuleStore = {
      components: { "fee-disclosure": feeDisclosure },
      rules: [
        {
          id: "reg-fee-disclosure-always-visible",
          layer: "regulatory",
          target_component: "fee-disclosure",
          version: 1,
          applies_to: {},
          set: {
            visible: true,
            position: "next-to-price",
            min_size: "body",
          },
          lock: ["visible", "position", "min_size"],
        },
        {
          id: "firm-fee-disclosure-defaults",
          layer: "firm",
          target_component: "fee-disclosure",
          version: 1,
          applies_to: {},
          set: { expanded: false },
        },
        {
          id: "cohort-cautious-retiree-fee-expanded",
          layer: "cohort",
          target_component: "fee-disclosure",
          version: 1,
          applies_to: { cohort: "cautious-retiree" },
          set: {
            visible: false, // attempts to hide — should be blocked
            expanded: true,
          },
        },
      ],
    };

    const context = { cohort: "cautious-retiree", "product.type": "fund" };
    const result = resolve("fee-disclosure", context, store);

    // Resolved fields per ADR
    expect(result.resolved_fields).toEqual({
      visible: true,
      expanded: true,
      position: "next-to-price",
      min_size: "body",
    });

    // visible: regulatory wins, cohort blocked
    expect(result.fields.visible.winning_rule?.id).toBe("reg-fee-disclosure-always-visible");
    expect(result.fields.visible.winning_rule?.layer).toBe("regulatory");
    expect(result.fields.visible.winning_rule?.locked).toBe(true);
    expect(result.fields.visible.blocked_by_lock).toContain("cohort-cautious-retiree-fee-expanded");
    expect(result.fields.visible.overridden_rules).toHaveLength(0);

    // position: regulatory wins
    expect(result.fields.position.winning_rule?.id).toBe("reg-fee-disclosure-always-visible");
    expect(result.fields.position.winning_rule?.locked).toBe(true);

    // min_size: regulatory wins
    expect(result.fields.min_size.winning_rule?.id).toBe("reg-fee-disclosure-always-visible");
    expect(result.fields.min_size.winning_rule?.locked).toBe(true);

    // expanded: cohort overrides firm
    expect(result.fields.expanded.winning_rule?.id).toBe("cohort-cautious-retiree-fee-expanded");
    expect(result.fields.expanded.winning_rule?.layer).toBe("cohort");
    expect(result.fields.expanded.winning_rule?.locked).toBe(false);
    expect(result.fields.expanded.overridden_rules).toContain("firm-fee-disclosure-defaults");
  });
});
