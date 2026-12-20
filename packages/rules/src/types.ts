export type Layer = "regulatory" | "firm" | "product" | "cohort" | "client";

export const LAYER_PRIORITY: Layer[] = [
  "regulatory",
  "firm",
  "product",
  "cohort",
  "client",
];

export const NEVER_HIDE_COMPONENTS: readonly string[] = [
  "fee-disclosure",
  "risk-warning",
  "capital-at-risk-notice",
  "cost-and-charges-summary",
];

export interface FieldDeclaration {
  type: "boolean" | "string" | "number" | "enum" | "position";
  enum_values?: string[];
  default?: unknown;
  description?: string;
}

export interface ComponentDefinition {
  id: string;
  label: string;
  atomic_level: "atom" | "molecule" | "organism" | "template";
  never_hide?: boolean;
  fields: Record<string, FieldDeclaration>;
  metadata_ref?: string;
  description?: string;
}

export type ComparisonObject =
  | { ">": number }
  | { ">=": number }
  | { "<": number }
  | { "<=": number }
  | { "=": unknown }
  | { in: string[] }
  | { not_in: string[] };

export type AppliesToValue =
  | string
  | number
  | boolean
  | string[]
  | ComparisonObject;

export interface Rule {
  id: string;
  layer: Layer;
  target_component: string;
  version?: number;
  applies_to?: Record<string, AppliesToValue>;
  set: Record<string, unknown>;
  lock?: string[];
}

export interface RuleFile {
  rules: Rule[];
}

/** How one field's value was determined. */
export interface FieldDecision {
  /** The final value. */
  value: unknown;
  /**
   * Present when the value came from a rule.
   * Absent when the value is the component default.
   */
  winning_rule?: {
    id: string;
    layer: Layer;
    version: number;
    /** True if this rule locked the field, preventing lower layers from changing it. */
    locked: boolean;
  };
  /** Source tag when no rule set this field. */
  source?: "default";
  /** Rule ids that were applicable but overridden by a higher-priority layer. */
  overridden_rules: string[];
  /** Rule ids that were applicable but blocked because the field was already locked. */
  blocked_by_lock: string[];
}

/** Resolution outcome for one component. */
export interface ComponentDecision {
  component_id: string;
  /** Final resolved value for each field. */
  resolved_fields: Record<string, unknown>;
  /** Per-field audit trail. */
  fields: Record<string, FieldDecision>;
}

/** Emitted once per screen render. */
export interface ScreenDecisionLog {
  /** ISO-8601 timestamp of the render. */
  rendered_at: string;
  /** Evaluation context used for this render. */
  context: Record<string, unknown>;
  /** One entry per component that was resolved. */
  components: ComponentDecision[];
}

export interface RuleStore {
  components: Record<string, ComponentDefinition>;
  rules: Rule[];
}

export class VisibilitySynonymError extends Error {
  constructor(
    public readonly fieldName: string,
    public readonly sourceId: string
  ) {
    super(
      `Field "${fieldName}" in "${sourceId}" is a visibility synonym (hidden/show/display/enabled). Use the canonical "visible" field instead.`
    );
    this.name = "VisibilitySynonymError";
  }
}
