/**
 * Command-line entry point for the layer-directory check (`pnpm run check-rules`).
 *
 * Kept separate from the logic so that it always runs when executed, like
 * check-mandatory-rules-cli.ts.
 */

import { fileURLToPath } from "node:url";
import { runLayerDirectoryCheck } from "./check-layer-directories.js";

// The repo root is three levels up from both src/ and the compiled dist/.
// A wrong path would pass silently, because a missing rules/ directory exits 0.
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

process.exitCode = runLayerDirectoryCheck(REPO_ROOT);
