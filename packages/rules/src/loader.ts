import Ajv from "ajv/dist/2020.js";
import ruleSchema from "../schemas/rule.schema.json" with { type: "json" };
import { checkFieldValue, describeExpected, formatValue } from "./field-values.js";
import {
  ComponentDefinition,
  NEVER_HIDE_COMPONENTS,
  Rule,
  RuleFile,
  RuleStore,
  Layer,
  VisibilitySynonymError,
} from "./types.js";

const ajv = new Ajv({ allErrors: true });
const validateRuleFile = ajv.compile(ruleSchema);

export class RuleValidationError extends Error {
  constructor(
    public readonly source: string,
    public readonly errors: unknown[]
  ) {
    super(`Rule validation failed in "${source}": ${JSON.stringify(errors)}`);
    this.name = "RuleValidationError";
  }
}

export class LayerMismatchError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly declaredLayer: string,
    public readonly directoryLayer: string
  ) {
    super(
      `Rule "${ruleId}" declares layer "${declaredLayer}" but lives in directory "${directoryLayer}".`
    );
    this.name = "LayerMismatchError";
  }
}

export class DuplicateRuleIdError extends Error {
  constructor(public readonly ruleId: string) {
    super(`Duplicate rule id "${ruleId}" found across rule files.`);
    this.name = "DuplicateRuleIdError";
  }
}

export class UnknownComponentError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly componentId: string
  ) {
    super(
      `Rule "${ruleId}" targets component "${componentId}" which is not registered.`
    );
    this.name = "UnknownComponentError";
  }
}

export class NeverHideViolationError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly componentId: string
  ) {
    super(
      `Rule "${ruleId}" attempts to set visible: false on never-hide component "${componentId}". This rule is invalid and must not be stored.`
    );
    this.name = "NeverHideViolationError";
  }
}

export class UndeclaredFieldError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly fieldName: string,
    public readonly componentId: string
  ) {
    super(
      `Rule "${ruleId}" sets field "${fieldName}" which is not declared in component "${componentId}".`
    );
    this.name = "UndeclaredFieldError";
  }
}

export class OutOfEnumError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly fieldName: string,
    public readonly value: unknown,
    public readonly allowedValues: string[]
  ) {
    super(
      `Rule "${ruleId}" sets field "${fieldName}" to "${value}" which is not in enum_values [${allowedValues.join(", ")}].`
    );
    this.name = "OutOfEnumError";
  }
}

export class FieldValueTypeError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly componentId: string,
    public readonly fieldName: string,
    public readonly value: unknown,
    public readonly expected: string
  ) {
    super(
      `Rule "${ruleId}" sets field "${fieldName}" on component "${componentId}" to ${formatValue(value)}; expected ${expected}.`
    );
    this.name = "FieldValueTypeError";
  }
}

export class LockSetCoherenceError extends Error {
  constructor(
    public readonly ruleId: string,
    public readonly fieldName: string
  ) {
    super(
      `Rule "${ruleId}" locks field "${fieldName}" but does not set it in the "set" map.`
    );
    this.name = "LockSetCoherenceError";
  }
}

const VISIBILITY_SYNONYMS = new Set(["hidden", "show", "display", "enabled"]);

/**
 * Validates an already-parsed rule file object against the rule schema and
 * performs semantic validation (layer coherence, never-hide, field declarations, etc.).
 *
 * @param rawFile   - The raw parsed YAML/JSON object.
 * @param source    - Description of the source (e.g. file path) used in error messages.
 * @param directoryLayer - The layer inferred from the directory path.
 * @param components - Registered component definitions for field-level validation.
 */
export function validateRuleFileObject(
  rawFile: unknown,
  source: string,
  directoryLayer: Layer,
  components: Record<string, ComponentDefinition>
): Rule[] {
  const valid = validateRuleFile(rawFile);
  if (!valid) {
    throw new RuleValidationError(source, validateRuleFile.errors ?? []);
  }

  const ruleFile = rawFile as unknown as RuleFile;

  for (const rule of ruleFile.rules) {
    // Layer/directory coherence
    if (rule.layer !== directoryLayer) {
      throw new LayerMismatchError(rule.id, rule.layer, directoryLayer);
    }

    // Unknown component check
    const component = components[rule.target_component];
    if (!component) {
      throw new UnknownComponentError(rule.id, rule.target_component);
    }

    // Never-hide check: reject at storage time
    if (
      NEVER_HIDE_COMPONENTS.includes(rule.target_component) &&
      component.never_hide === true &&
      "visible" in rule.set &&
      rule.set["visible"] === false
    ) {
      throw new NeverHideViolationError(rule.id, rule.target_component);
    }

    // Visibility synonym check
    for (const fieldName of Object.keys(rule.set)) {
      if (VISIBILITY_SYNONYMS.has(fieldName)) {
        throw new VisibilitySynonymError(fieldName, rule.id);
      }
    }

    // Lock/set coherence check
    if (rule.lock) {
      for (const lockedField of rule.lock) {
        if (!(lockedField in rule.set)) {
          throw new LockSetCoherenceError(rule.id, lockedField);
        }
      }
    }

    // Undeclared field check
    for (const fieldName of Object.keys(rule.set)) {
      if (!(fieldName in component.fields)) {
        throw new UndeclaredFieldError(rule.id, fieldName, rule.target_component);
      }
    }

    // Value checks, shared with the CI check in check-field-values.ts
    for (const [fieldName, value] of Object.entries(rule.set)) {
      const problem = checkFieldValue(fieldName, value, component.fields);
      if (problem === null) continue;
      if (problem.kind === "undeclared") {
        throw new UndeclaredFieldError(rule.id, fieldName, rule.target_component);
      }
      if (problem.kind === "out-of-enum") {
        throw new OutOfEnumError(rule.id, fieldName, value, problem.allowed);
      }
      throw new FieldValueTypeError(
        rule.id,
        rule.target_component,
        fieldName,
        value,
        describeExpected(problem)
      );
    }
  }

  return ruleFile.rules;
}

/**
 * Builds a RuleStore from already-validated component definitions and
 * a list of rule file descriptors. Each descriptor carries the raw
 * parsed content, source label, and directory layer.
 *
 * This function enforces duplicate-id uniqueness across the full set.
 */
export function buildRuleStore(
  components: Record<string, ComponentDefinition>,
  ruleFileDescriptors: Array<{
    raw: unknown;
    source: string;
    directoryLayer: Layer;
  }>
): RuleStore {
  const allRules: Rule[] = [];
  const seenIds = new Map<string, string>(); // id -> source

  for (const descriptor of ruleFileDescriptors) {
    const rules = validateRuleFileObject(
      descriptor.raw,
      descriptor.source,
      descriptor.directoryLayer,
      components
    );

    for (const rule of rules) {
      if (seenIds.has(rule.id)) {
        throw new DuplicateRuleIdError(rule.id);
      }
      seenIds.set(rule.id, descriptor.source);
      allRules.push(rule);
    }
  }

  return { components, rules: allRules };
}
