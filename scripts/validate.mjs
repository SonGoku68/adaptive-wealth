/**
 * validate.mjs
 *
 * Validates every YAML file under rules/ against packages/rules/schemas/rule.schema.json
 * and every component definition YAML under packages/components/ (if the directory
 * exists) against packages/rules/schemas/component.schema.json.
 *
 * Exit 0  — all files valid.
 * Exit 1  — one or more files failed; errors printed to stderr.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import Ajv2020 from 'ajv/dist/2020.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(__dirname, '..');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function loadJson(absPath) {
  return JSON.parse(readFileSync(absPath, 'utf8'));
}

function loadYaml(absPath) {
  return yaml.load(readFileSync(absPath, 'utf8'));
}

/** Recursively collect all *.yaml / *.yml files under a directory. */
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
// Setup AJV (JSON Schema draft-2020-12)
// ---------------------------------------------------------------------------

const ajv = new Ajv2020({ strict: false, allErrors: true });

// ---------------------------------------------------------------------------
// Load schemas
// ---------------------------------------------------------------------------

const schemasDir = join(ROOT, 'packages/rules/schemas');
const ruleSchema = loadJson(join(schemasDir, 'rule.schema.json'));
const validateRule = ajv.compile(ruleSchema);

let validateComponent = null;
const componentSchemaPath = join(schemasDir, 'component.schema.json');
if (existsSync(componentSchemaPath)) {
  const componentSchema = loadJson(componentSchemaPath);
  validateComponent = ajv.compile(componentSchema);
}

// ---------------------------------------------------------------------------
// Validate rules/
// ---------------------------------------------------------------------------

let failures = 0;

const rulesDir = join(ROOT, 'rules');
const ruleFiles = collectYaml(rulesDir);

if (ruleFiles.length === 0) {
  console.log('validate: no rule files found under rules/ — skipping rule validation');
} else {
  for (const file of ruleFiles) {
    const rel = relative(ROOT, file);
    let doc;
    try {
      doc = loadYaml(file);
    } catch (err) {
      console.error(`FAIL  ${rel}\n      YAML parse error: ${err.message}`);
      failures++;
      continue;
    }
    const valid = validateRule(doc);
    if (valid) {
      console.log(`ok    ${rel}`);
    } else {
      console.error(`FAIL  ${rel}`);
      for (const e of validateRule.errors) {
        console.error(`      ${e.instancePath || '(root)'}  ${e.message}`);
      }
      failures++;
    }
  }
}

// ---------------------------------------------------------------------------
// Validate packages/components/ (optional — only if dir exists)
// ---------------------------------------------------------------------------

const componentsDir = join(ROOT, 'packages/components');
const componentFiles = collectYaml(componentsDir);

if (componentFiles.length === 0) {
  console.log('validate: no component YAMLs found under packages/components/ — skipping component validation');
} else if (!validateComponent) {
  console.error(`validate: component YAMLs found but ${componentSchemaPath} is missing — cannot validate`);
  failures++;
} else {
  for (const file of componentFiles) {
    const rel = relative(ROOT, file);
    let doc;
    try {
      doc = loadYaml(file);
    } catch (err) {
      console.error(`FAIL  ${rel}\n      YAML parse error: ${err.message}`);
      failures++;
      continue;
    }
    const valid = validateComponent(doc);
    if (valid) {
      console.log(`ok    ${rel}`);
    } else {
      console.error(`FAIL  ${rel}`);
      for (const e of validateComponent.errors) {
        console.error(`      ${e.instancePath || '(root)'}  ${e.message}`);
      }
      failures++;
    }
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

const total = ruleFiles.length + componentFiles.length;
if (failures > 0) {
  console.error(`\nvalidate: ${failures}/${total} file(s) failed.`);
  process.exit(1);
} else {
  console.log(`\nvalidate: all ${total} file(s) passed.`);
}
