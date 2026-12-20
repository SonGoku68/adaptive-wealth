# ADR 0002 — Agent Coordination and Merge Policy

**Date:** 2026-12-20
**Author:** Architect agent
**Status:** Accepted
**Amendment:** 2026-12-20, requested by Fran and accepted when Fran merges the pull request that adds this line — adds Fran's standing merge rule, including merges by the main session (Decisions 1 and 2, Test 4), and makes `.github/CODEOWNERS` a protected path (Decision 2, Test 1).

---

## Context

Adaptive Wealth uses a multi-agent workflow: product-owner, architect, engineer, qa, reviewer, and design-system agents each operate with delegated authority to open branches, write code, run tests, and merge pull requests. Without explicit coordination rules, agents could merge changes to governance files — schemas, regulatory rules, CI configuration, the agent charters themselves, and CLAUDE.md — without any human review. This would silently undermine the compliance and safety guarantees that the whole system depends on.

Specifically, the risk is:

1. An agent could modify `rules/regulatory/` or `rules/firm/` without the `approved-by-fran` label that CLAUDE.md requires, bypassing the governance gate.
2. An agent could change `packages/rules/schemas/` and alter the JSON Schema that enforces never-hide and lock semantics, invalidating the guarantees from ADR 0001.
3. An agent could change `.github/workflows/` to remove or weaken the CI checks that enforce those schemas.
4. An agent could edit `CLAUDE.md` or `.claude/agents/` to relax the hard rules that all other agents must obey.
5. An agent could edit `docs/adr/` and alter ratified architectural decisions without human notice.
6. The main Claude Code session (the one the user talks to) could act as a silent editor rather than a coordinator, conflating conversation with implementation and making it impossible to audit which agent was responsible for which change.

A simple, auditable coordination rule is needed to close all five risks with a single mechanism.

---

## Decision

Three decisions are made together because they form a single coherent policy.

### Decision 1 — The main session coordinates only

The main Claude Code session (the one Fran interacts with directly) is the coordinator. It routes work to specialist agents, assembles their outputs, and communicates results to Fran. It never edits files directly.

When a reviewer agent finds an issue with a pull request, the finding is routed back to the agent that owns the work (engineer, qa, design-system) for the agent to fix on its branch. The main session does not apply fixes on the agent's behalf.

This keeps the responsibility boundary clear: agents own the work in their domains; the main session owns coordination only.

Merging a pull request under the standing rule in Decision 2 is part of coordination, not a file edit, so the main session may do it.

### Decision 2 — Merge authority and protected paths

**Standing rule from Fran.** For a pull request that touches no protected path, the reviewer agent is run; if it posts `review-approved` and CI is green, the pull request is merged without asking Fran. Protected-path pull requests still wait for Fran.

Under this rule, agents (engineer, qa, design-system) and the main session may merge a pull request when both of the following conditions are met:

1. The `review-approved` label is present on the PR, applied by the reviewer agent.
2. CI is green (all required status checks pass).

The main session may merge in no other case without Fran.

**Exception — protected paths.** Neither an agent nor the main session may merge a PR that touches any of the following paths. Those PRs require Fran to merge manually:

| Protected path | Reason |
|---|---|
| `rules/regulatory/` | Regulatory compliance rules; `approved-by-fran` label required to edit at all |
| `rules/firm/` | Firm governance rules; `approved-by-fran` label required to edit at all |
| `packages/rules/schemas/` | JSON Schemas that define never-hide and lock semantics (ADR 0001) |
| `.github/workflows/` | CI configuration; an agent weakening CI is indistinguishable from a silent rule violation |
| `.github/CODEOWNERS` | Decides when GitHub requires Fran's review; an agent changing it could remove that requirement |
| `CLAUDE.md` | The house rules every agent must follow; only Fran may change the rules agents obey |
| `.claude/agents/` | Agent charters that define what each agent owns and is permitted to do |
| `docs/adr/` | Ratified architectural decisions; changes here alter the foundation all agents build on |

An agent that determines a PR it has opened touches a protected path must label the issue `needs-fran`, add a comment identifying the protected path(s), and stop without merging. It must not attempt to work around the restriction.

### Decision 3 — CODEOWNERS enforcement

A `CODEOWNERS` file at `.github/CODEOWNERS` assigns all protected paths to `@SonGoku68`. Once Fran configures branch protection in GitHub settings (required status check: `ci`; required CODEOWNERS review for protected paths), GitHub will enforce a mandatory review from `@SonGoku68` before any merge can proceed on those paths, regardless of which agent or automation initiates it. This is the machine-enforced backstop; Decisions 1 and 2 above are the agent-enforced behavioural layer.

---

## Consequences

### What this enables

- **Clear escalation path.** When a PR touches a governance file, there is a single, unambiguous answer: Fran must merge it. Agents do not need to reason about whether a particular change is "significant enough" to escalate.
- **Compliance-critical files cannot be silently changed by automation.** The combination of agent behavioural rules (Decision 2) and GitHub CODEOWNERS enforcement (Decision 3) means protected paths require human review at two independent levels.
- **Audit trail.** Because the main session never edits files, every file change in the repository was made on a named branch by a named agent (or by Fran). The git blame and PR history tell a complete story.
- **Reviewer findings go to the right owner.** Because the main session does not apply fixes, the branch history shows that the engineer (or qa, or design-system) agent made the correction. The reviewer's finding and the fix are traceable to specific agents.

### What this rules out

- **Fully autonomous merges to governance paths.** No sprint can deliver a change to `rules/regulatory/`, `CLAUDE.md`, or any other protected path without Fran's merge. Agents must plan sprints accordingly and not schedule work on protected paths without Fran's availability.
- **The main session acting as an editor.** Even if the main session could implement a faster fix than routing back to the owning agent, it must not. The coordination boundary is strict.
- **Self-modifying agent charters.** An agent cannot update its own charter in `.claude/agents/` as part of sprint work. Charter changes require a separate issue, an ADR if architectural, and Fran's merge.

### Operational note

Branch protection must be configured by Fran in GitHub settings before the CODEOWNERS file has any enforcement effect:

1. Go to repository Settings > Branches > Add branch protection rule for `main`.
2. Enable "Require a pull request before merging".
3. Enable "Require status checks to pass before merging" and add `ci` as a required check.
4. Enable "Require review from Code Owners".
5. Enable "Do not allow bypassing the above settings" so that administrators (including Fran's own account acting as an agent session) cannot skip the CODEOWNERS check.

Until branch protection is active, the CODEOWNERS file is advisory only and GitHub will not block merges. Agents must therefore apply Decision 2 behaviourally as the operative control in the interim.

---

## Alternatives Considered

### Alternative 1 — Require Fran to review every pull request

Apply the CODEOWNERS rule to `**/*` (all files) so that every PR requires Fran's review before merge.

**Rejected because:** This would eliminate the main benefit of the multi-agent workflow. Sprint throughput depends on agents being able to merge non-governance work autonomously after CI and reviewer approval. Fran reviewed every PR in a small-team setting would become the bottleneck, and the agent workflow would offer no practical advantage over a traditional solo-developer loop.

The protected-paths list is the minimum necessary scope for mandatory human review. Everything outside that list is safe to delegate.

### Alternative 2 — No merge restrictions; rely on CI alone

Trust that CI (schema validation, resolver tests, never-hide checks) will catch any harmful change before it has effect, and allow agents to merge any green PR.

**Rejected because:** CI can only test what it has been programmed to test. A change to `.github/workflows/` that removes or weakens a CI step would pass CI (the step was removed) and would be mergeable before anyone noticed. Similarly, a change to `CLAUDE.md` that relaxes a hard rule does not fail any test — it changes the rules that govern tests. The protected-paths list exists precisely for files whose corruption cannot be detected by running the code.

---

## Tests That Prove the Design Works

The following tests do not test code — they test the process and configuration described in this ADR. The reviewer agent and QA agent are responsible for verifying these on each sprint.

1. **`codeowners-file-present`** — `.github/CODEOWNERS` exists and contains an entry for each of the eight protected paths mapping to `@SonGoku68`. Automated: run the following from the repository root. It passes if it prints nothing; otherwise it names each path without a valid entry. Comment lines do not count as entries.

   ```bash
   for p in rules/regulatory/ rules/firm/ packages/rules/schemas/ .github/workflows/ \
            .github/CODEOWNERS CLAUDE.md .claude/agents/ docs/adr/; do
     awk -v p="$p" '$1 == p && $2 == "@SonGoku68" { ok = 1 } END { exit !ok }' \
       .github/CODEOWNERS || echo "missing: $p"
   done
   ```

2. **`claude-md-coordination-section-present`** — `CLAUDE.md` contains the "Agent coordination" section with all three rules (main session coordinates only; merge requires `review-approved` + green CI; protected paths list). Automated: grep for `review-approved` in `CLAUDE.md`.

3. **`protected-path-pr-labelled-needs-fran`** (manual, per sprint) — Before any sprint ends, the reviewer agent verifies that any PR touching a protected path was labelled `needs-fran` and was not merged by an agent. This is a checklist item in the sprint review, not a code test.

4. **`main-session-no-file-edits`** (manual, per sprint) — Inspect the git log and the pull request history. Every file change on `main` should trace to a pull request whose branch commits were made by a named specialist agent (or by Fran), not by the main session. Merge or squash commits that the main session creates by merging a pull request under Decision 2 are allowed, because they add no changes of their own. This is a code-review hygiene check.

---

## Worked Example

**Scenario:** The engineer agent is implementing issue #13 (`packages/rules`). While doing so, it realises the JSON Schema in `packages/rules/schemas/rule.schema.json` needs a small addition to support a new operator in `applies_to`.

1. The engineer agent pushes the schema change to `issue-13-rules-engine` and opens a PR.
2. The reviewer agent runs its checks and applies `review-approved`. CI is green.
3. The engineer agent checks whether the PR touches any protected path. `packages/rules/schemas/` is on the protected list.
4. The engineer agent labels the issue `needs-fran`, adds a comment: "This PR touches `packages/rules/schemas/` (protected path per ADR 0002). It has `review-approved` and green CI. Waiting for Fran to merge."
5. The engineer agent stops. It does not merge.
6. Fran reviews the schema change, confirms it is consistent with ADR 0001, and merges the PR.

The schema change is now on `main` with a human merge in the audit trail.
