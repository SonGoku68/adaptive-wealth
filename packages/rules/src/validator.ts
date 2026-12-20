import Ajv from "ajv/dist/2020.js";
import componentSchema from "../schemas/component.schema.json" with { type: "json" };
import { ComponentDefinition, NEVER_HIDE_COMPONENTS, VisibilitySynonymError } from "./types.js";

const ajv = new Ajv({ allErrors: true });
const validateComponent = ajv.compile(componentSchema);

export class ComponentValidationError extends Error {
  constructor(
    public readonly componentId: string | undefined,
    public readonly errors: unknown[]
  ) {
    super(
      `Component validation failed${componentId ? ` for "${componentId}"` : ""}: ${JSON.stringify(errors)}`
    );
    this.name = "ComponentValidationError";
  }
}

export class NeverHideConfigError extends Error {
  constructor(public readonly componentId: string) {
    super(
      `Component "${componentId}" must have never_hide: true — it is on the never-hide list.`
    );
    this.name = "NeverHideConfigError";
  }
}

const VISIBILITY_SYNONYMS = new Set(["hidden", "show", "display", "enabled"]);

/**
 * Validates a raw object against the component JSON Schema.
 * Throws ComponentValidationError if validation fails.
 * Throws NeverHideConfigError if a never-hide component omits never_hide: true.
 */
export function validateComponentDefinition(raw: unknown): ComponentDefinition {
  const valid = validateComponent(raw);
  if (!valid) {
    const id =
      raw && typeof raw === "object" && "id" in raw
        ? String((raw as Record<string, unknown>).id)
        : undefined;
    throw new ComponentValidationError(id, validateComponent.errors ?? []);
  }

  const component = raw as unknown as ComponentDefinition;

  if (
    NEVER_HIDE_COMPONENTS.includes(component.id) &&
    component.never_hide !== true
  ) {
    throw new NeverHideConfigError(component.id);
  }

  // Visibility synonym check
  for (const fieldName of Object.keys(component.fields)) {
    if (VISIBILITY_SYNONYMS.has(fieldName)) {
      throw new VisibilitySynonymError(fieldName, component.id);
    }
  }

  return component;
}
