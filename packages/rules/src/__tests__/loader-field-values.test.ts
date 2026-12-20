/**
 * The loader rejects the same values as the CI check (issue #47): the shared
 * case list in field-value-cases.ts runs against both.
 */

import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import {
  FieldValueTypeError,
  OutOfEnumError,
  UndeclaredFieldError,
  validateRuleFileObject,
} from "../loader.js";
import type { ComponentDefinition, FieldDeclaration } from "../types.js";
import { FIELD_VALUE_CASES, VISIBLE_ACCEPTED, VISIBLE_REJECTED } from "./field-value-cases.js";

function load(set: Record<string, unknown>, fields: Record<string, FieldDeclaration>) {
  const component: ComponentDefinition = { id: "chart", label: "Chart", atomic_level: "atom", fields };
  const raw = { rules: [{ id: "r1", layer: "cohort", target_component: "chart", set }] };
  return () => validateRuleFileObject(raw, "rules/cohort/a.yaml", "cohort", { chart: component });
}

describe("loader: shared field value cases", () => {
  it.each(FIELD_VALUE_CASES)(
    "$yaml for $declaration.type field (ok: $ok)",
    ({ declaration, yaml: value, ok }) => {
      const check = load({ f: yaml.load(value) }, { visible: { type: "boolean" }, f: declaration });

      if (ok) {
        expect(check).not.toThrow();
      } else {
        expect(check).toThrow(
          declaration.type === "enum" || (declaration.enum_values && typeof yaml.load(value) === "string")
            ? OutOfEnumError
            : FieldValueTypeError
        );
      }
    }
  );

  it.each(VISIBLE_REJECTED)("rejects visible: %s", (value) => {
    expect(load({ visible: yaml.load(value) }, { visible: { type: "boolean" } })).toThrow(
      FieldValueTypeError
    );
  });

  it('rejects visible: "false" when visible is declared as string', () => {
    expect(load({ visible: "false" }, { visible: { type: "string" } })).toThrow(FieldValueTypeError);
  });

  it.each(VISIBLE_ACCEPTED)("accepts visible: %s", (value) => {
    expect(load({ visible: yaml.load(value) }, { visible: { type: "boolean" } })).not.toThrow();
  });

  it("names the rule, field, value and expected type", () => {
    expect(load({ visible: null }, { visible: { type: "boolean" } })).toThrow(
      'Rule "r1" sets field "visible" on component "chart" to null; expected boolean (true or false).'
    );
  });

  it("still throws UndeclaredFieldError for an undeclared field", () => {
    expect(load({ colour: "red" }, { visible: { type: "boolean" } })).toThrow(UndeclaredFieldError);
  });

  it.each(["toString", "constructor"])("throws UndeclaredFieldError for %s", (field) => {
    expect(load({ [field]: "x" }, { visible: { type: "boolean" } })).toThrow(UndeclaredFieldError);
  });
});
