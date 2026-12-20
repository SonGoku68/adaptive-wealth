# ADR 0001 — Rules Engine: Schema, Resolver and Decision Log

**Date:** 2026-12-20
**Author:** Architect agent
**Status:** Accepted
**Amendment:** Accepted by Fran, 2026-12-20 — Precedence model confirmed as Model B (cascade with locks). Regulatory fields are implicitly locked. See resolver algorithm section.

---

## Context

Adaptive Wealth composes every screen at request time from a governed library of atomic components. The experience must adapt across three client cohorts (cautious retiree, growth investor, new-to-wealth) and multiple regulatory contexts, without anyone hand-building a screen. That means the system must:

1. Know what each component is (its identity and render contract) — the **component definition**.
2. Know when and how each component should appear — a **rule** that is owned at one of five layers.
3. Resolve competing rules into a single instruction per field — the **resolver**.
4. Record why each field has the value it has — the **decision log** — so a compliance reviewer can audit any rendered screen.

### Regulatory and UX drivers

Four components are on the **never-hide list** (charter.md, docs/brief.md):

- `fee-disclosure`
- `risk-warning`
- `capital-at-risk-notice`
- `cost-and-charges-summary`

These must be visible wherever their associated products appear, for every client, regardless of cohort or personalisation. A rule that would set `visible: false` on any of them must be rejected with a validation error before it is ever stored or resolved.

The rule schema, precedence order, and never-hide list may not be changed without an approved ADR and Fran's explicit sign-off (charter.md). This ADR therefore describes the initial, locked-down design.

### The layer model

Rules are owned at exactly one of five layers, highest precedence first:

| Priority | Layer | Owner | Mutable by agents alone? |
|---|---|---|---|
| 1 | `regulatory` | Compliance (Fran) | No — `approved-by-fran` label required |
| 2 | `firm` | Product leadership (Fran) | No — `approved-by-fran` label required |
| 3 | `product` | Product-owner agent | With approval |
| 4 | `cohort` | Analytics agent | Within CI-enforced limits (from Sprint 4) |
| 5 | `client` | Analytics agent | Within CI-enforced limits (from Sprint 4) |

Higher layers set defaults; lower layers may override any field that is not locked. Locks are the only protection mechanism. A rule may explicitly **lock** individual fields using the `lock` field. Additionally, every field set by a regulatory-layer rule is locked automatically, regardless of whether `lock` is present in that rule file — no lower layer may ever override a regulatory field. No other layer has implicit locks.

---

## Decision

This ADR adopts **Model B: cascade with locks.** Higher layers set defaults; lower layers may override any field that is not locked. Locks (explicit, or implicit for regulatory) are the only way to prevent a lower layer from overriding a field.

**Automatic-lock rule:** Every field set by a regulatory-layer rule is locked automatically. Explicit `lock` declarations on regulatory rules are redundant but permitted for clarity. No other layer has implicit locks.

Implement a rules engine in `packages/rules/` that consists of:

1. A **component JSON Schema** (`packages/rules/schemas/component.schema.json`) that every `component.yaml` in `packages/components` must validate against.
2. A **rule JSON Schema** (`packages/rules/schemas/rule.schema.json`) that every YAML rule file under `rules/<layer>/` must validate against when loaded.
3. A **resolver** (`packages/rules/resolver`) that takes a component id, an evaluation context, and the full set of applicable rules, and returns a resolved field map plus a decision log entry.
4. A **decision log** emitted per screen render, one entry per component, serialised as JSON.

---

## Component JSON Schema

File: `packages/rules/schemas/component.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://adaptive-wealth/schemas/component.schema.json",
  "title": "ComponentDefinition",
  "description": "The identity and render contract of one atomic component.",
  "type": "object",
  "required": ["id", "label", "atomic_level", "fields"],
  "additionalProperties": false,
  "properties": {
    "id": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9-]*$",
      "description": "Stable, kebab-case identifier. Never changes after first publication."
    },
    "label": {
      "type": "string",
      "description": "Human-readable display name. Must come from this file; never hard-coded in application code."
    },
    "atomic_level": {
      "type": "string",
      "enum": ["atom", "molecule", "organism", "template"],
      "description": "Atomic design tier."
    },
    "never_hide": {
      "type": "boolean",
      "default": false,
      "description": "If true, any rule that would set visible: false is a validation error. Set by this ADR for the four regulatory components; requires a new approved ADR and Fran's approval to change."
    },
    "fields": {
      "type": "object",
      "description": "Map of field name to its type declaration. These are the only fields rules may target. The field `visible` is a reserved field present on every component with type boolean; it controls whether the component is rendered.",
      "minProperties": 1,
      "additionalProperties": {
        "$ref": "#/$defs/FieldDeclaration"
      }
    },
    "metadata_ref": {
      "type": "string",
      "description": "Relative path to the component.yaml file that owns display metadata (labels, copy, icons). Optional; present when the component has a separate metadata file."
    },
    "description": {
      "type": "string",
      "description": "Free-text description for documentation purposes."
    }
  },
  "$defs": {
    "FieldDeclaration": {
      "type": "object",
      "required": ["type"],
      "additionalProperties": false,
      "properties": {
        "type": {
          "type": "string",
          "enum": ["boolean", "string", "number", "enum", "position"],
          "description": "Data type of the field value."
        },
        "enum_values": {
          "type": "array",
          "items": { "type": "string" },
          "description": "Allowed values when type is enum."
        },
        "default": {
          "description": "Value used when no rule sets this field."
        },
        "description": {
          "type": "string"
        }
      }
    }
  }
}
```

**Note on `visible`:** `visible` is a reserved field that every component must declare in its `fields` map with `type: boolean`. It is the single field controlling whether the component is rendered. No synonyms (`hidden`, `show`, `display`, `enabled`) are permitted in rule `set` maps or component field declarations; the validator rejects any such synonym.

**Note on never-hide components and regulatory rules:** Each component with `never_hide: true` must have a corresponding rule in the `regulatory` layer (not the firm layer) that sets `visible: true`, `position`, and `min_size`, and locks all three fields. This ensures the strongest governance layer owns the guarantee.

### Never-hide list bootstrap

The four components below must have `never_hide: true` in their component definition from the moment they are created. Any attempt to omit or set this to `false` without an approved ADR is a schema-level validation error enforced by CI.

```
fee-disclosure
risk-warning
capital-at-risk-notice
cost-and-charges-summary
```

---

## Rule JSON Schema

File: `packages/rules/schemas/rule.schema.json`

A rule file lives at `rules/<layer>/<filename>.yaml` and contains a top-level `rules` array. Each element targets one component and sets one or more fields.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://adaptive-wealth/schemas/rule.schema.json",
  "title": "RuleFile",
  "description": "One rule file containing one or more rules for a single layer.",
  "type": "object",
  "required": ["rules"],
  "additionalProperties": false,
  "properties": {
    "rules": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/Rule" }
    }
  },
  "$defs": {
    "Rule": {
      "type": "object",
      "required": ["id", "layer", "target_component", "set"],
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]*$",
          "description": "Unique identifier within this repository. Kebab-case. Used in decision log and tie-breaking."
        },
        "layer": {
          "type": "string",
          "enum": ["regulatory", "firm", "product", "cohort", "client"],
          "description": "The governance layer this rule belongs to. Must match the directory it lives in."
        },
        "target_component": {
          "type": "string",
          "pattern": "^[a-z][a-z0-9-]*$",
          "description": "The id of the component this rule affects."
        },
        "version": {
          "type": "integer",
          "minimum": 1,
          "default": 1,
          "description": "Rule version. Higher version wins in a same-layer tie after scope comparison."
        },
        "applies_to": {
          "$ref": "#/$defs/AppliesTo",
          "description": "Conditions that must all be true for this rule to be a candidate. Omit to match all contexts."
        },
        "set": {
          "type": "object",
          "description": "Map of field name to value. Each field must be declared in the target component's fields map.",
          "minProperties": 1,
          "additionalProperties": true
        },
        "lock": {
          "type": "array",
          "items": { "type": "string" },
          "default": [],
          "description": "List of field names (must be a subset of the keys in `set`) that lower-priority layers may not override. On regulatory-layer rules, all fields in `set` are treated as locked regardless of this field's value. On all other layers, only fields listed here (or `lock: true` for all fields) are locked."
        }
      }
    },
    "AppliesTo": {
      "type": "object",
      "description": "All conditions are ANDed. Each key is a dot-notation context path; the value is a literal, an array of literals (any-of match), or a comparison object.",
      "additionalProperties": {
        "oneOf": [
          { "type": "string" },
          { "type": "number" },
          { "type": "boolean" },
          { "type": "array", "items": { "type": "string" } },
          { "type": "object" }
        ]
      },
      "examples": [
        { "product.type": ["fund", "etf", "managed-portfolio"] },
        { "cohort": "cautious-retiree" },
        { "behaviour.opened_fee_detail": { ">": 3 } },
        { "client.portfolio_value": { ">=": 50000 } },
        { "cohort": { "in": ["cautious-retiree", "growth-investor"] } }
      ]
    }
  }
}
```

### `applies_to` comparison object syntax

When a condition value needs to express a range or set membership test rather than an exact literal match, use a JSON object with a single operator key. The supported operators are:

| Operator | Meaning |
|---|---|
| `">"` | Greater than |
| `">="` | Greater than or equal to |
| `"<"` | Less than |
| `"<="` | Less than or equal to |
| `"="` | Exact equality (same as a bare literal, provided for explicitness) |
| `"in"` | Context value is one of the listed values |
| `"not_in"` | Context value is none of the listed values |

Example: `{ "behaviour.opened_fee_detail": { ">": 3 } }` matches any context where `behaviour.opened_fee_detail` is greater than 3. Example: `{ "cohort": { "in": ["cautious-retiree", "growth-investor"] } }` matches two cohorts at once. Bare literals (`"cautious-retiree"`, `true`, `42`) remain valid and are treated as implicit `"="` comparisons. Array literals (`["fund", "etf"]`) remain valid and are treated as implicit `"in"` comparisons.

### Layer directory constraint

A CI check must verify that the `layer` field in every rule matches the subdirectory the file lives in. A rule with `layer: regulatory` found in `rules/cohort/` is a build error.

---

## Resolver Algorithm

### Inputs

- `component_id` — the id of the component being resolved.
- `context` — a flat or dot-nested object describing the current request: `{ product.type, cohort, client.*, behaviour.* }`.
- `rule_store` — all rules, grouped by layer, already schema-validated and free of layer/directory mismatches.

### Output

- `resolved_fields` — map of field name to winning value.
- `decision_log_entry` — one `ComponentDecision` object (see Decision-log format section).

### Step-by-step

**Step 1 — Collect candidates.**
For each of the five layers in ascending priority order (regulatory first), gather every rule where `target_component === component_id`. Call this set `candidates`.

**Step 2 — Filter by context.**
For each candidate rule, evaluate its `applies_to` conditions against the current `context`. A rule with no `applies_to` matches all contexts. A rule whose any condition does not match is discarded. The remaining rules are `applicable`.

**Step 3 — Group by layer.**
Partition `applicable` into five buckets: `regulatory`, `firm`, `product`, `cohort`, `client`.

**Step 4 — Within-layer tie-break.**
Within each bucket, if more than one rule sets the same field, select the winning rule for that field using this deterministic order:

1. **Narrower scope wins.** A rule with a more specific `applies_to` filter wins over a broader one. Scope is compared by counting conditions in `applies_to`: more conditions means narrower. When rules have no `applies_to` (match-all), they are treated as the broadest scope. Independently, `client`-scoped rules are considered narrower than `cohort`, `cohort` narrower than `product`, `product` narrower than `firm`, and `firm` narrower than `regulatory` — but this cross-layer ordering only applies within-layer when a rule has an `applies_to` filter that targets a client- or cohort-specific attribute versus a broader product attribute. When scope is still equal, proceed to the next criterion.
2. **Higher `version` wins.**
3. **Lexicographically smaller `id` wins** (last resort; never random).

After tie-breaking, each bucket yields at most one winning value per field. Call this the bucket's `resolved_map`.

**Step 5 — Cross-layer merge with lock enforcement.**
Initialise an empty `final_map` and an empty `lock_set` (a set of field names that have been locked).

Iterate layers in cascade order from regulatory to client: `regulatory` → `firm` → `product` → `cohort` → `client`. Each layer may override the previous layer's unlocked fields.

A field is immutable (in `lock_set`) if: (a) it was set by the regulatory layer (automatic lock — no explicit `lock` declaration required), or (b) the winning rule for that field on any earlier layer carried an explicit `lock` for that field.

For each layer's `resolved_map`:

```
for each (field, value) in resolved_map:
    if field in lock_set:
        record this rule as BLOCKED (locked by a higher layer)
        skip
    final_map[field] = value
    record this rule as WINNING for this field
    if current_layer == regulatory OR field in winning_rule.lock:
        lock_set.add(field)   // regulatory fields are always locked on write
```

**Step 6 — Apply defaults.**
For any field declared in the component's `fields` map that is not yet in `final_map`, set it to the field's `default` value. Record source as `default`.

**Step 7 — Never-hide check.**
If the component has `never_hide: true` and `final_map["visible"] === false`: raise a `NeverHideViolation` error. This must not reach a rendered screen. The error surfaces in CI when rule files are loaded, not at runtime — because a rule that sets `visible: false` on a never-hide component is invalid at the moment of storage, not at resolution.

The resolver enforces the check at resolution time as a safety net; the primary enforcement is a schema-level CI gate that rejects such a rule file on commit.

**Step 8 — Emit decision log entry.**
Construct one `ComponentDecision` object from the records gathered in Steps 4–6 (see Decision-log format section) and return it alongside `final_map`.

### Pseudocode

```
function resolve(component_id, context, rule_store):
    component   = rule_store.components[component_id]
    candidates  = rule_store.rules.filter(r => r.target_component == component_id)
    applicable  = candidates.filter(r => matches(r.applies_to, context))

    buckets = groupByLayer(applicable)   // keyed: regulatory|firm|product|cohort|client

    per_layer_resolved = {}
    for layer in [regulatory, firm, product, cohort, client]:
        per_layer_resolved[layer] = tieBreak(buckets[layer])
        // tieBreak: for each field, pick winner by narrower scope > higher version > smaller id

    final_map  = {}
    lock_set   = new Set()
    field_log  = {}   // field -> FieldDecision

    // Iterate in cascade order: regulatory sets defaults; each subsequent layer may override unlocked fields.
    for layer in [regulatory, firm, product, cohort, client]:
        for (field, winning_rule) in per_layer_resolved[layer]:
            if field in lock_set:
                field_log[field].blocked_by_lock.push(winning_rule.id)
            else:
                final_map[field] = winning_rule.set[field]
                // A field is locked if set by regulatory (automatic) OR the rule carries an explicit lock.
                is_locked = (layer == "regulatory") OR (field in winning_rule.lock)
                field_log[field] = {
                    value: winning_rule.set[field],
                    winning_rule_id: winning_rule.id,
                    layer: layer,
                    version: winning_rule.version,
                    locked: is_locked,
                    overrides: []   // filled by lower-layer rules that arrive later
                }
                if is_locked:
                    lock_set.add(field)

    for (field, decl) in component.fields:
        if field not in final_map:
            final_map[field] = decl.default
            field_log[field] = { value: decl.default, source: "default" }

    if component.never_hide and final_map["visible"] == false:
        throw NeverHideViolation(component_id)

    return { resolved_fields: final_map, field_log }
```

---

## Decision-log Format

Every screen render emits one `ScreenDecisionLog` object. It is serialised to JSON and stored alongside the rendered layout spec. The compliance reviewer reads this to audit any screen.

### TypeScript interfaces

```typescript
/** Emitted once per screen render. */
interface ScreenDecisionLog {
  /** ISO-8601 timestamp of the render. */
  rendered_at: string;
  /** Evaluation context used for this render. */
  context: Record<string, unknown>;
  /** One entry per component that was resolved. */
  components: ComponentDecision[];
}

/** Resolution outcome for one component. */
interface ComponentDecision {
  component_id: string;
  /** Final resolved value for each field. */
  resolved_fields: Record<string, unknown>;
  /** Per-field audit trail. */
  fields: Record<string, FieldDecision>;
}

/** How one field's value was determined. */
interface FieldDecision {
  /** The final value. */
  value: unknown;
  /**
   * Present when the value came from a rule.
   * Absent when the value is the component default.
   */
  winning_rule?: {
    id: string;
    layer: "regulatory" | "firm" | "product" | "cohort" | "client";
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
```

---

## Worked Example — `fee-disclosure`

### Setup

Component definition (abbreviated):

```yaml
id: fee-disclosure
label: Fee Disclosure
atomic_level: organism
never_hide: true
fields:
  visible:
    type: boolean
    default: true
  expanded:
    type: boolean
    default: false
  position:
    type: enum
    enum_values: [inline, next-to-price, footer]
    default: inline
  min_size:
    type: enum
    enum_values: [caption, body, heading]
    default: body
```

Rules in play:

```yaml
# rules/regulatory/fee-disclosure.yaml
rules:
  - id: reg-fee-disclosure-always-visible
    layer: regulatory
    target_component: fee-disclosure
    version: 1
    applies_to: {}            # matches all contexts
    set:
      visible: true
      position: next-to-price
      min_size: body
    lock: [visible, position, min_size]   # all three fields locked; no lower layer may change them
```

```yaml
# rules/firm/fee-disclosure.yaml
rules:
  - id: firm-fee-disclosure-defaults
    layer: firm
    target_component: fee-disclosure
    version: 1
    applies_to: {}            # matches all contexts
    set:
      expanded: false         # firm default; not locked — cohort may override
```

```yaml
# rules/cohort/cautious-retiree.yaml
rules:
  - id: cohort-cautious-retiree-fee-expanded
    layer: cohort
    target_component: fee-disclosure
    version: 1
    applies_to:
      cohort: cautious-retiree
    set:
      visible: false          # attempts to hide fee-disclosure — blocked by regulatory lock
      expanded: true
```

Context for this render:

```json
{ "cohort": "cautious-retiree", "product.type": "fund" }
```

### Resolution trace

**Step 1 — Collect candidates.**
All three rules target `fee-disclosure`. All are candidates.

**Step 2 — Filter by context.**
- `reg-fee-disclosure-always-visible`: no `applies_to` conditions — matches. Retained.
- `firm-fee-disclosure-defaults`: no `applies_to` conditions — matches. Retained.
- `cohort-cautious-retiree-fee-expanded`: `cohort: cautious-retiree` matches context. Retained.

**Step 3 — Group by layer.**
- `regulatory` bucket: `[reg-fee-disclosure-always-visible]`
- `firm` bucket: `[firm-fee-disclosure-defaults]`
- `cohort` bucket: `[cohort-cautious-retiree-fee-expanded]`

**Step 4 — Within-layer tie-break.**
Only one rule per bucket; no tie to break.

**Step 5 — Cross-layer merge (regulatory down to client).**

Process `regulatory` layer first:

Note: The `lock: [visible, position, min_size]` on `reg-fee-disclosure-always-visible` is redundant — regulatory fields are always locked automatically — but is included for documentation clarity.

| Field | Value | Locked? | Action |
|---|---|---|---|
| `visible` | `true` | Yes (regulatory implicit lock; `lock` declaration is redundant but present) | Written to `final_map`; `visible` added to `lock_set` |
| `position` | `next-to-price` | Yes (regulatory implicit lock) | Written to `final_map`; `position` added to `lock_set` |
| `min_size` | `body` | Yes (regulatory implicit lock) | Written to `final_map`; `min_size` added to `lock_set` |

Process `firm` layer next:

| Field | Value | Action |
|---|---|---|
| `expanded` | `false` | Not locked. Written to `final_map`. |

Process `cohort` layer next:

| Field | Value | Action |
|---|---|---|
| `visible` | `false` | `visible` is in `lock_set` — rule is **blocked**. Recorded in `blocked_by_lock`. |
| `expanded` | `true` | Not locked. Overrides firm value. Written to `final_map`. |

**Step 6 — Apply defaults.**
All declared fields now have values. No defaults needed.

**Step 7 — Never-hide check.**
`fee-disclosure` has `never_hide: true`. `final_map["visible"]` is `true`. Check passes.

**Step 8 — Final resolved fields.**

```json
{
  "visible":  true,
  "expanded": true,
  "position": "next-to-price",
  "min_size": "body"
}
```

### Decision log entry

```json
{
  "component_id": "fee-disclosure",
  "resolved_fields": {
    "visible":  true,
    "expanded": true,
    "position": "next-to-price",
    "min_size": "body"
  },
  "fields": {
    "visible": {
      "value": true,
      "winning_rule": {
        "id": "reg-fee-disclosure-always-visible",
        "layer": "regulatory",
        "version": 1,
        "locked": true
      },
      "overridden_rules": [],
      "blocked_by_lock": ["cohort-cautious-retiree-fee-expanded"]
    },
    "position": {
      "value": "next-to-price",
      "winning_rule": {
        "id": "reg-fee-disclosure-always-visible",
        "layer": "regulatory",
        "version": 1,
        "locked": true
      },
      "overridden_rules": [],
      "blocked_by_lock": []
    },
    "min_size": {
      "value": "body",
      "winning_rule": {
        "id": "reg-fee-disclosure-always-visible",
        "layer": "regulatory",
        "version": 1,
        "locked": true
      },
      "overridden_rules": [],
      "blocked_by_lock": []
    },
    "expanded": {
      "value": true,
      "winning_rule": {
        "id": "cohort-cautious-retiree-fee-expanded",
        "layer": "cohort",
        "version": 1,
        "locked": false
      },
      "overridden_rules": ["firm-fee-disclosure-defaults"],
      "blocked_by_lock": []
    }
  }
}
```

**Outcome:** The regulatory rule locks `visible`, `position`, and `min_size` at the strongest governance layer. The firm rule sets a default for `expanded` (not locked). The cautious-retiree cohort rule is blocked on `visible` by the regulatory lock but successfully sets `expanded: true`.

---

## Tests That Prove the Design

All tests live in `packages/rules/`. The test runner may be Jest or Vitest; the choice is left to the implementing engineer. Tests must pass in CI before any merge.

### Schema validation tests

1. **`component-schema-valid-minimal`** — A component definition with only the required fields (`id`, `label`, `atomic_level`, `fields` with one entry) passes schema validation. Covers: schema completeness.

2. **`component-schema-rejects-missing-id`** — A component definition without `id` fails schema validation with an error referencing the `id` property. Covers: required-field enforcement.

3. **`component-schema-rejects-invalid-atomic-level`** — `atomic_level: "page"` fails validation. Covers: enum constraint.

4. **`rule-schema-valid-minimal`** — A rule with only `id`, `layer`, `target_component`, and `set` (one field) passes schema validation. Covers: schema completeness.

5. **`rule-schema-rejects-lock-without-set-key`** — A rule with `lock: ["visible"]` but `set` not containing `visible` fails validation. Covers: lock/set coherence. (Note: this may need a custom validator rather than pure JSON Schema; the engineer must decide the implementation, but the test must exist.)

6. **`rule-schema-rejects-unknown-layer`** — `layer: "session"` fails enum validation. Covers: layer constraint (session is not a stored layer).

### Layer/directory coherence tests

7. **`layer-directory-mismatch-rejected`** — Loading a rule file from `rules/cohort/` where `layer: "regulatory"` throws a `LayerMismatchError`. Covers: CI layer gate invariant.

### Resolver tests

8. **`resolver-higher-layer-wins`** — Given a `firm` rule and a `cohort` rule both setting `visible` on the same component, the `firm` value is in `resolved_fields`. Covers: layer precedence.

9. **`resolver-lock-blocks-lower-layer`** — Given a `firm` rule that sets `visible: true` with `lock: ["visible"]` and a `cohort` rule that sets `visible: false`, the cohort rule is recorded in `blocked_by_lock` and `visible` remains `true`. Covers: lock semantics.

10. **`resolver-lock-does-not-affect-unlocked-fields`** — In the same setup as test 9, the cohort rule's other fields (e.g. `expanded`) are still applied. Covers: lock is field-scoped, not rule-scoped.

11. **`resolver-applies-to-filters-by-context`** — A rule with `applies_to: { cohort: "growth-investor" }` is not applied when context is `{ cohort: "cautious-retiree" }`. Covers: context filtering.

12. **`resolver-no-applies-to-matches-all`** — A rule with no `applies_to` is applied for every context. Covers: universal applicability.

13. **`resolver-tie-break-by-scope`** — Two cohort rules targeting the same field on the same component; the one with more conditions in `applies_to` (narrower scope) wins. Covers: within-layer tie-break, step 1.

14. **`resolver-tie-break-by-version`** — Two cohort rules with equal scope; the one with higher `version` wins. Covers: within-layer tie-break, step 2.

15. **`resolver-tie-break-by-rule-id`** — Two cohort rules identical in scope and version; the lexicographically smaller `id` wins. Covers: determinism guarantee.

16. **`resolver-applies-to-comparison-object`** — A rule with `applies_to: { "behaviour.opened_fee_detail": { ">": 3 } }` is applied when the context value is `4` and not applied when the context value is `2`. Covers: comparison object evaluation.

17. **`resolver-default-applied-when-no-rule`** — A field declared in the component with a default value receives that default when no rule sets it; `source: "default"` appears in the decision log. Covers: default fallback.

18. **`resolver-decision-log-shape`** — The returned `ComponentDecision` object satisfies the TypeScript interface shape (all required keys present, correct types). Covers: log contract.

19. **`resolver-decision-log-records-overridden-rules`** — When a lower-layer rule is overridden by a higher-layer rule on the same field, the lower-layer rule id appears in `overridden_rules`. Covers: audit completeness.

### Never-hide enforcement tests

20. **`never-hide-rule-storage-rejected`** — A rule file containing a rule that sets `visible: false` on `fee-disclosure` (a never-hide component) is rejected at schema validation time, before the resolver runs. The validator throws a `NeverHideViolationError` and the rule is never stored. Covers: primary never-hide gate at the storage boundary.

21. **`never-hide-resolver-safety-net`** — If (despite the storage gate) a rule that sets `visible: false` on a never-hide component reaches the resolver, the resolver throws `NeverHideViolation`. Covers: defence-in-depth.

22. **`never-hide-other-fields-unaffected`** — A rule that sets `expanded: true` on `fee-disclosure` (without touching `visible`) is accepted and resolved normally. Covers: never-hide is field-specific, not rule-level rejection of all rules for the component.

23. **`never-hide-list-is-exhaustive`** — A test fixture that asserts exactly these four component ids have `never_hide: true`: `fee-disclosure`, `risk-warning`, `capital-at-risk-notice`, `cost-and-charges-summary`. Covers: never-hide list integrity against accidental omission.

### Full-scenario test

24. **`scenario-lock-semantics-non-never-hide`** — Uses an ordinary component `performance-chart` (not on the never-hide list) with fields `visible` (boolean), `chart_type` (enum: `bar`, `line`, `area`), and `time_range` (enum: `1m`, `6m`, `1y`). A regulatory rule sets `visible: true` and `chart_type: line` with `lock: [visible, chart_type]`. A cohort rule (growth-investor) attempts to set `visible: false` and `chart_type: area`. Asserts: `resolved_fields.visible === true`, `resolved_fields.chart_type === "line"`, `fields.visible.blocked_by_lock` contains the cohort rule id, `fields.chart_type.blocked_by_lock` contains the cohort rule id, `fields.time_range` is resolved from the cohort rule or falls back to default (the cohort rule may freely set `time_range` as it is not locked). Covers: lock semantics on a non-never-hide component; confirms that locks are field-scoped and that unlocked fields remain overridable.

### Additional validation tests

25. **`rule-schema-rejects-undeclared-field`** — A rule that sets a field not declared in the target component's `fields` map is rejected at validation time. Covers: field targeting contract; prevents rules from silently doing nothing.

26. **`rule-schema-rejects-out-of-enum`** — A rule that sets a field to a value outside the field's declared `enum_values` list is rejected at validation time. Covers: value domain enforcement.

27. **`rule-load-rejects-duplicate-ids`** — Two rule files each containing a rule with the same `id` value cause a `DuplicateRuleIdError` at load time. The error is not silently resolved by keeping one and discarding the other; both files must be rejected. Covers: rule id uniqueness invariant.

28. **`rule-load-rejects-unknown-component`** — A rule whose `target_component` does not match any registered component id is rejected at load time with a `UnknownComponentError`. Covers: component registry integrity; prevents orphaned rules.

29. **`resolver-unlocked-cohort-overrides-firm`** — A firm rule sets a field (e.g. `expanded: false`) on an ordinary component that is not on the never-hide list and carries no `lock` for that field. A cohort rule sets the same field to a different value (e.g. `expanded: true`). The resolver returns the cohort value in `resolved_fields`. The firm rule's id appears in `overridden_rules` for that field in the decision log. Covers: Model B core behaviour — lower layers may override any unlocked field.

30. **`resolver-regulatory-implicit-lock`** — A regulatory rule sets a field (e.g. `visible: true`) WITHOUT an explicit `lock` declaration (the `lock` array is absent or empty). A firm rule attempts to set the same field to a different value (e.g. `visible: false`). The resolver blocks the firm rule: `resolved_fields` retains the regulatory value, and the firm rule's id appears in `blocked_by_lock` for that field in the decision log. Covers: automatic-lock behaviour — regulatory fields are always locked regardless of whether `lock` is declared.

---

## Consequences

### What this design enables

- **Full auditability.** Every rendered screen carries a decision log that shows, for each field of each component, which rule won, what it locked, and what it blocked. The compliance reviewer persona can inspect any screen without access to source code.
- **Safe delegation.** Because layers are enforced by the resolver and locks are explicit in rule files, analytics agents can safely write cohort and client rules knowing that regulatory and firm rules are protected.
- **Deterministic rendering.** Tie-breaking is fully deterministic (narrower scope → higher version → smaller id); given the same context and rule store, the resolver always returns the same layout.
- **Schema-driven validation.** Both component definitions and rule files are validated against JSON Schemas before they can influence a render. Invalid files are rejected in CI, not at runtime.
- **Never-hide as a first-class guarantee.** The four regulatory components cannot be hidden by any rule; this is enforced at two levels (storage validation and resolver safety net), and the guarantee is owned by the regulatory layer.

### What this design rules out

- **Session-layer rules are not stored.** The `session` layer mentioned in the rules brief is handled by the composer at request time and is not part of the persistent rule store. It has no schema, no file representation, and does not appear in the resolver's layer loop. If session-layer persistence is needed, a new ADR is required.
- **Dynamic component creation.** The resolver operates on a fixed component registry. No rule can create a component that does not already exist in `packages/components`. This is an explicit out-of-scope item in the rules brief.
- **Personal recommendations.** The cohort and client layers personalise by cohort membership and aggregated behaviour signals, not by ranking products for an individual. Any rule that would constitute a personal recommendation (selecting a specific product for an individual client) is out of scope and must be rejected.
- **Free-form field values.** Only fields declared in a component's `fields` map can be targeted by rules. Rules targeting undeclared fields are rejected at schema validation.

---

## Not covered: component presence

This ADR covers field-level values (`visible`, `position`, `min_size`, etc.) only. The resolver assumes the component is already a candidate for the current screen; it resolves how that component should be configured, not whether it must appear at all.

Component presence — whether a component such as `fee-disclosure` must appear on a screen at all (for example, whenever a fund is displayed) — is out of scope here and will be addressed in ADR 0002. Presence is a screen-composition concern, not a field-resolution concern, and requires its own schema and enforcement mechanism.

The QA mandatory-rule CI check (issue #14) must test both presence and visibility once ADR 0002 is accepted. Until then, issue #14 may only test visibility rules.

---

## Alternatives Considered

### Alternative 1 — Client-side-only logic (feature flags / React context)

The simplest approach would be to encode all personalisation as React feature flags resolved in the browser, keyed on cohort.

**Rejected because:**

- There is no auditable decision log. A compliance reviewer cannot inspect why a component appeared or was hidden.
- The never-hide guarantee would be a code convention, not a checked invariant. Any engineer could accidentally violate it.
- Regulatory and firm rules would be mixed into application code, making them invisible to compliance and hard to change without a code deployment.
- Multiple cohorts and regulatory contexts would require a combinatorial explosion of conditional branches.

### Alternative 2 — An off-the-shelf rules engine library (e.g. json-rules-engine, Drools)

A mature rules engine library would provide condition evaluation and could be wrapped with our layer model.

**Rejected because:**

- These libraries are designed for event-driven or forward-chaining rule systems (if X then fire action Y). Our use case is field-resolution: given competing rules, pick the winning value per field. The mental model is an override stack, not a firing sequence.
- Lock semantics (a field frozen by a higher layer) are not a first-class concept in any surveyed library. Implementing them would require wrapping the library in custom logic anyway.
- The decision log format, never-hide guarantee, and layer/directory coherence check are all bespoke requirements that would be bolted on top of any third-party library, increasing the total surface area.
- Keeping the resolver as a small, purpose-built module in `packages/rules/` means every engineer can read and test it without learning a third-party API. Boring, well-known patterns preferred.

---

*This ADR is awaiting Fran's approval. The rule schema, precedence order, and never-hide list defined here may not be changed without a new approved ADR.*
