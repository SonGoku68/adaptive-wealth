import {
  ComponentDecision,
  FieldDecision,
  Layer,
  LAYER_PRIORITY,
  Rule,
  RuleStore,
  AppliesToValue,
  ComparisonObject,
} from "./types.js";

export class NeverHideViolation extends Error {
  constructor(public readonly componentId: string) {
    super(
      `Never-hide violation: component "${componentId}" resolved to visible: false.`
    );
    this.name = "NeverHideViolation";
  }
}

/** Retrieve a dot-notation path value from a flat or nested context object. */
function getContextValue(
  context: Record<string, unknown>,
  path: string
): unknown {
  // Support both flat keys ("product.type") and nested objects
  if (path in context) return context[path];

  const parts = path.split(".");
  let current: unknown = context;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Evaluate one applies_to condition against the context. */
function evaluateCondition(
  contextValue: unknown,
  condition: AppliesToValue
): boolean {
  // Array literal = implicit "in"
  if (Array.isArray(condition)) {
    return condition.includes(contextValue as string);
  }

  // Comparison object
  if (condition !== null && typeof condition === "object") {
    const obj = condition as ComparisonObject;
    const keys = Object.keys(obj);
    if (keys.length !== 1) return false;
    const op = keys[0] as keyof ComparisonObject;

    switch (op) {
      case ">":
        return typeof contextValue === "number" && contextValue > (obj as { ">": number })[">"];
      case ">=":
        return typeof contextValue === "number" && contextValue >= (obj as { ">=": number })[">="];
      case "<":
        return typeof contextValue === "number" && contextValue < (obj as { "<": number })["<"];
      case "<=":
        return typeof contextValue === "number" && contextValue <= (obj as { "<=": number })["<="];
      case "=":
        return contextValue === (obj as { "=": unknown })["="];
      case "in":
        return (obj as { in: string[] })["in"].includes(contextValue as string);
      case "not_in":
        return !(obj as { not_in: string[] })["not_in"].includes(contextValue as string);
      default:
        return false;
    }
  }

  // Bare literal = exact equality
  return contextValue === condition;
}

/** Returns true if all applies_to conditions match the context. */
function matchesContext(
  rule: Rule,
  context: Record<string, unknown>
): boolean {
  if (!rule.applies_to) return true;
  for (const [path, condition] of Object.entries(rule.applies_to)) {
    const contextValue = getContextValue(context, path);
    if (!evaluateCondition(contextValue, condition)) return false;
  }
  return true;
}

/** Count the number of conditions in applies_to (more = narrower scope). */
function scopeCount(rule: Rule): number {
  if (!rule.applies_to) return 0;
  return Object.keys(rule.applies_to).length;
}

/**
 * Within-layer tie-break: for a set of rules competing for the same field,
 * returns the winning rule.
 * 1. Narrower scope (more applies_to conditions) wins.
 * 2. Higher version wins.
 * 3. Lexicographically smaller id wins.
 */
function tieBreak(candidates: Rule[]): Rule {
  return candidates.reduce((winner, candidate) => {
    const winnerScope = scopeCount(winner);
    const candidateScope = scopeCount(candidate);
    if (candidateScope > winnerScope) return candidate;
    if (candidateScope < winnerScope) return winner;

    const winnerVersion = winner.version ?? 1;
    const candidateVersion = candidate.version ?? 1;
    if (candidateVersion > winnerVersion) return candidate;
    if (candidateVersion < winnerVersion) return winner;

    return candidate.id < winner.id ? candidate : winner;
  });
}

/**
 * Resolves a component's fields given a context and rule store.
 * Returns a ComponentDecision containing resolved_fields and per-field audit.
 */
export function resolve(
  componentId: string,
  context: Record<string, unknown>,
  ruleStore: RuleStore
): ComponentDecision {
  const component = ruleStore.components[componentId];
  if (!component) {
    throw new Error(`Component "${componentId}" not found in rule store.`);
  }

  // Step 1: Collect candidates
  const candidates = ruleStore.rules.filter(
    (r) => r.target_component === componentId
  );

  // Step 2: Filter by context
  const applicable = candidates.filter((r) => matchesContext(r, context));

  // Step 3: Group by layer
  const buckets: Record<Layer, Rule[]> = {
    regulatory: [],
    firm: [],
    product: [],
    cohort: [],
    client: [],
  };
  for (const rule of applicable) {
    buckets[rule.layer].push(rule);
  }

  // Step 4: Within-layer tie-break — per field, find the winning rule
  // Returns a map of field -> winning Rule for that layer
  function resolveLayer(rules: Rule[]): Map<string, Rule> {
    const fieldToRules = new Map<string, Rule[]>();
    for (const rule of rules) {
      for (const field of Object.keys(rule.set)) {
        if (!fieldToRules.has(field)) fieldToRules.set(field, []);
        fieldToRules.get(field)!.push(rule);
      }
    }
    const result = new Map<string, Rule>();
    for (const [field, competing] of fieldToRules) {
      result.set(field, tieBreak(competing));
    }
    return result;
  }

  const perLayerResolved: Record<Layer, Map<string, Rule>> = {
    regulatory: resolveLayer(buckets.regulatory),
    firm: resolveLayer(buckets.firm),
    product: resolveLayer(buckets.product),
    cohort: resolveLayer(buckets.cohort),
    client: resolveLayer(buckets.client),
  };

  // Step 5: Cross-layer merge with lock enforcement
  const finalMap: Record<string, unknown> = {};
  const lockSet = new Set<string>();
  const fieldLog: Record<string, FieldDecision> = {};

  /** Returns true if the rule explicitly locks this field via the lock array. */
  function isExplicitlyLocked(rule: Rule, field: string): boolean {
    return Array.isArray(rule.lock) && rule.lock.includes(field);
  }

  for (const layer of LAYER_PRIORITY) {
    for (const [field, winningRule] of perLayerResolved[layer]) {
      if (lockSet.has(field)) {
        // Blocked by a lock from a higher layer
        if (!fieldLog[field]) {
          fieldLog[field] = {
            value: finalMap[field],
            overridden_rules: [],
            blocked_by_lock: [],
          };
        }
        fieldLog[field].blocked_by_lock.push(winningRule.id);
      } else {
        const isLocked = winningRule.layer === 'regulatory' || isExplicitlyLocked(winningRule, field);
        if (field in finalMap) {
          // Field was already set by a higher-priority layer (without locking).
          // Lower-priority layers can override unlocked fields.
          // Record the previous winning rule as overridden.
          const previousWinningId = fieldLog[field].winning_rule?.id;
          if (previousWinningId) {
            // Carry over blocked_by_lock from the previous field log entry
            const prevBlocked = fieldLog[field].blocked_by_lock;
            finalMap[field] = winningRule.set[field];
            fieldLog[field] = {
              value: winningRule.set[field],
              winning_rule: {
                id: winningRule.id,
                layer,
                version: winningRule.version ?? 1,
                locked: isLocked,
              },
              overridden_rules: [...fieldLog[field].overridden_rules, previousWinningId],
              blocked_by_lock: prevBlocked,
            };
          } else {
            // Previous entry had no winning_rule (e.g. from default) — just overwrite
            const prevBlocked = fieldLog[field].blocked_by_lock;
            finalMap[field] = winningRule.set[field];
            fieldLog[field] = {
              value: winningRule.set[field],
              winning_rule: {
                id: winningRule.id,
                layer,
                version: winningRule.version ?? 1,
                locked: isLocked,
              },
              overridden_rules: [],
              blocked_by_lock: prevBlocked,
            };
          }
          if (isLocked) {
            lockSet.add(field);
          }
        } else {
          // First time this field is being set
          finalMap[field] = winningRule.set[field];
          fieldLog[field] = {
            value: winningRule.set[field],
            winning_rule: {
              id: winningRule.id,
              layer,
              version: winningRule.version ?? 1,
              locked: isLocked,
            },
            overridden_rules: [],
            blocked_by_lock: [],
          };
          if (isLocked) {
            lockSet.add(field);
          }
        }
      }
    }
  }

  // Step 6: Apply defaults
  for (const [fieldName, decl] of Object.entries(component.fields)) {
    if (!(fieldName in finalMap)) {
      finalMap[fieldName] = decl.default;
      fieldLog[fieldName] = {
        value: decl.default,
        source: "default",
        overridden_rules: [],
        blocked_by_lock: [],
      };
    }
  }

  // Step 7: Never-hide safety net
  if (component.never_hide === true && finalMap["visible"] === false) {
    throw new NeverHideViolation(componentId);
  }

  // Step 8: Return ComponentDecision
  return {
    component_id: componentId,
    resolved_fields: finalMap,
    fields: fieldLog,
  };
}
