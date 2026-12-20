/**
 * Checks one `set` value against the target component's field declaration
 * (issue #47). The CI check (check-field-values.ts) and the loader both call
 * checkFieldValue, so they accept and reject the same values.
 */

import type { FieldDeclaration } from "./types.js";

export type FieldValueProblem =
  | { kind: "undeclared" }
  /** The value is not of the declared type. */
  | { kind: "wrong-type"; expected: string }
  /** The value is not one of the declared enum_values. */
  | { kind: "out-of-enum"; allowed: string[] };

const VISIBLE_PROBLEM: FieldValueProblem = { kind: "wrong-type", expected: "boolean (true or false)" };

const TYPE_TESTS: Record<
  Exclude<FieldDeclaration["type"], "enum">,
  { test: (value: unknown) => boolean; expected: string }
> = {
  boolean: { test: (v) => typeof v === "boolean", expected: "boolean (true or false)" },
  string: { test: (v) => typeof v === "string", expected: "string (text)" },
  number: {
    test: (v) => typeof v === "number" && Number.isFinite(v),
    expected: "number (a finite number)",
  },
  position: { test: (v) => typeof v === "string", expected: "position (text)" },
};

/**
 * Checks `visible`, which must be a boolean in every rule, with or without a
 * component definition and whatever type the definition declares.
 */
export function checkVisibleValue(value: unknown): FieldValueProblem | null {
  return typeof value === "boolean" ? null : VISIBLE_PROBLEM;
}

/**
 * Checks a value against the declaration of `field` in a component
 * definition's `fields` map. Only the map's own keys count as declared, so a
 * field named "toString" or "constructor" is undeclared.
 */
export function checkFieldValue(
  field: string,
  value: unknown,
  fields: Record<string, FieldDeclaration>
): FieldValueProblem | null {
  if (!Object.hasOwn(fields, field)) return { kind: "undeclared" };
  const declaration = fields[field];
  if (field === "visible") return checkVisibleValue(value);

  const allowed = declaration.enum_values;
  if (declaration.type === "enum") {
    return typeof value === "string" && allowed?.includes(value)
      ? null
      : { kind: "out-of-enum", allowed: allowed ?? [] };
  }

  const { test, expected } = TYPE_TESTS[declaration.type];
  if (!test(value)) return { kind: "wrong-type", expected };
  if (declaration.type === "position" && allowed && !allowed.includes(value as string)) {
    return { kind: "out-of-enum", allowed };
  }
  return null;
}

/** What a problem expected, for messages. */
export function describeExpected(problem: FieldValueProblem): string {
  if (problem.kind === "wrong-type") return problem.expected;
  if (problem.kind === "out-of-enum") {
    return problem.allowed.length > 0
      ? `one of: ${problem.allowed.join(", ")}`
      : "one of the enum_values, but the definition declares none";
  }
  return "a field the component declares";
}

/** Formats a parsed YAML value for messages. Unlike JSON, keeps NaN and Infinity. */
export function formatValue(value: unknown): string {
  if (typeof value === "number") return String(value);
  if (value instanceof Date) return `${value.toISOString()} (a YAML date)`;
  return JSON.stringify(value) ?? String(value);
}
