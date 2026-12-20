/**
 * Command-line entry point for the mandatory-rule check (`pnpm run check-rules`).
 *
 * Kept separate from the logic so that it always runs when executed, with no
 * "is this the main module?" test that could fail and silently skip the check.
 */

import { fileURLToPath } from "node:url";
import { runMandatoryRuleCheck } from "./check-mandatory-rules.js";

// The repo root is three levels up from both src/ and the compiled dist/.
// A wrong path would pass silently, because a missing rules/ directory exits 0.
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

process.exitCode = runMandatoryRuleCheck(REPO_ROOT);
