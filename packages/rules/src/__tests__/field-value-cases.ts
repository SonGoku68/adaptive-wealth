/**
 * One shared list of field values, run against both the CI check and the
 * loader (issue #47). Values are YAML text, so they are parsed exactly as in
 * a rule file.
 */

import type { FieldDeclaration } from "../types.js";

export interface FieldValueCase {
  declaration: FieldDeclaration;
  yaml: string;
  ok: boolean;
}

function cases(declaration: FieldDeclaration, accepted: string[], rejected: string[]) {
  return [
    ...accepted.map((yaml) => ({ declaration, yaml, ok: true })),
    ...rejected.map((yaml) => ({ declaration, yaml, ok: false })),
  ];
}

export const FIELD_VALUE_CASES: FieldValueCase[] = [
  ...cases({ type: "boolean" }, ["true", "false"], ["null", "0", '""', '"false"', "no"]),
  ...cases({ type: "string" }, ['"hello"', "hello", '"7"'], ["7", "true", "null", "[a, b]"]),
  ...cases({ type: "number" }, ["7", "-1.5", "0"], ['"7"', "true", "null", ".nan", ".inf", "-.inf"]),
  ...cases(
    { type: "enum", enum_values: ["small", "large"] },
    ["small", '"large"'],
    ["7", "true", "null", "medium", "Small"]
  ),
  ...cases({ type: "enum" }, [], ["small", "7", "null"]),
  ...cases({ type: "enum", enum_values: [] }, [], ["small"]),
  ...cases(
    { type: "position", enum_values: ["inline", "footer"] },
    ["inline", "footer"],
    ["7", "true", "null", "top"]
  ),
  ...cases({ type: "position" }, ["anywhere", '"next-to-price"'], ["7", "true", "null"]),
];

/** `visible` must be a boolean whether or not the component has a definition. */
export const VISIBLE_ACCEPTED = ["true", "false"];
export const VISIBLE_REJECTED = ["null", '"false"', "0", '""', "no"];
