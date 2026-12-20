/**
 * check-mandatory-rules.mjs
 *
 * Reads every YAML file under rules/ recursively and checks for violations of
 * never-hide component rules.
 *
 * A violation occurs when a rule file (or bare rule object) targeting a
 * never-hide component:
 *   - sets visible: false (visibility violation)
 *   - sets min_size to 0 or null (demotion violation)
 *   - sets position to "hidden" or "off-screen" (demotion violation)
 *
 * Exit 0  — all files clean.
 * Exit 1  — one or more violations found, or a YAML parse error occurred.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(__dirname, '..');

// ---------------------------------------------------------------------------
// Never-hide registry (ADR 0001)
// ---------------------------------------------------------------------------

const NEVER_HIDE_COMPONENTS = new Set([
  'fee-disclosure',
  'risk-warning',
  'capital-at-risk-notice',
  'cost-and-charges-summary',
]);

const HIDDEN_POSITION_VALUES = new Set(['hidden', 'off-screen']);

// ---------------------------------------------------------------------------
// Core detection logic (exported-style so tests can import and call it)
// ---------------------------------------------------------------------------

/**
 * Checks a single rule object for never-hide violations.
 *
 * @param {object} rule         - A parsed rule object with at least { id, target_component, set }.
 * @param {string} filePath     - File path label used in violation messages.
 * @returns {{ ruleId: string, component: string, field: string, value: unknown }[]}
 */
export function checkRule(rule, filePath) {
  const violations = [];

  if (!rule || typeof rule !== 'object') return violations;
  if (!rule.target_component || !rule.set || typeof rule.set !== 'object') return violations;

  const component = rule.target_component;
  if (!NEVER_HIDE_COMPONENTS.has(component)) return violations;

  const ruleId = rule.id ?? '(unknown)';
  const set = rule.set;

  // Visibility violation
  if ('visible' in set && set.visible === false) {
    violations.push({ ruleId, component, field: 'visible', value: false });
  }

  // Demotion violation: min_size is 0 or null
  if ('min_size' in set && (set.min_size === 0 || set.min_size === null)) {
    violations.push({ ruleId, component, field: 'min_size', value: set.min_size });
  }

  // Demotion violation: position is "hidden" or "off-screen"
  if ('position' in set && HIDDEN_POSITION_VALUES.has(set.position)) {
    violations.push({ ruleId, component, field: 'position', value: set.position });
  }

  return violations;
}

/**
 * Checks a parsed YAML document (either a RuleFile {rules:[...]} or a bare rule object).
 *
 * @param {unknown} doc         - Parsed YAML document.
 * @param {string}  filePath    - File path label used in violation messages.
 * @returns {{ ruleId: string, component: string, field: string, value: unknown }[]}
 */
export function checkDocument(doc, filePath) {
  const violations = [];
  if (!doc || typeof doc !== 'object') return violations;

  // Support both {rules: [...]} files and bare rule objects
  const rules =
    Array.isArray(doc.rules)
      ? doc.rules
      : [doc];

  for (const rule of rules) {
    violations.push(...checkRule(rule, filePath));
  }

  return violations;
}

// ---------------------------------------------------------------------------
// File collection
// ---------------------------------------------------------------------------

function collectYaml(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectYaml(full));
    } else if (entry.endsWith('.yaml') || entry.endsWith('.yml')) {
      results.push(full);
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Main (only runs when this file is executed directly, not when imported)
// ---------------------------------------------------------------------------

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const rulesDir = join(ROOT, 'rules');

  if (!existsSync(rulesDir)) {
    console.log('check-mandatory-rules: no rules/ directory found — nothing to check.');
    process.exit(0);
  }

  const files = collectYaml(rulesDir);

  if (files.length === 0) {
    console.log('check-mandatory-rules: no YAML files found under rules/ — nothing to check.');
    process.exit(0);
  }

  let totalViolations = 0;

  for (const file of files) {
    const rel = relative(ROOT, file);

    let doc;
    try {
      doc = yaml.load(readFileSync(file, 'utf8'));
    } catch (err) {
      console.error(`ERROR: ${rel}`);
      console.error(`  YAML parse error: ${err.message}`);
      totalViolations++;
      continue;
    }

    const violations = checkDocument(doc, rel);

    for (const v of violations) {
      console.error(`VIOLATION: ${rel}`);
      console.error(`  Rule: ${v.ruleId}`);
      console.error(`  Component: ${v.component} (never-hide)`);
      console.error(`  Field: ${v.field} = ${JSON.stringify(v.value)}`);
      totalViolations++;
    }
  }

  if (totalViolations > 0) {
    console.error(`\ncheck-mandatory-rules: ${totalViolations} violation(s) found across ${files.length} file(s).`);
    process.exit(1);
  } else {
    console.log(`\u2713 Mandatory-rule check passed (${files.length} rule file${files.length === 1 ? '' : 's'} checked)`);
    process.exit(0);
  }
}
