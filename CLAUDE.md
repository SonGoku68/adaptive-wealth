# House rules for every agent in this repo

Read charter.md first. It defines the mission, scope and what needs Fran's approval.

## Structure (create as needed)
- apps/web — React + TypeScript renderer. No hand-built screens: render layout specs only.
- packages/components — atomic component library (Storybook). Each component has component.yaml metadata.
- packages/rules — rule schema (JSON Schema), resolver, decision log.
- rules/regulatory, rules/firm, rules/product, rules/cohort, rules/client — rule files (YAML).
- services/api — Python FastAPI with synthetic data only.
- docs/ — brief, ADRs (docs/adr/NNNN-title.md), definition of done.

## How we work
- One GitHub issue per piece of work. One branch per issue: `issue-<number>-<short-name>`.
- Every PR links an issue, no exceptions; when Fran requests work directly, the product-owner agent creates the issue first.
- Small pull requests that reference their issue ("Closes #N").
- Tests with every change. Never merge with failing tests.
- Follow docs/definition-of-done.md.
- Use the `gh` CLI for issues and pull requests.

## Hard rules
- Never edit rules/regulatory/ or rules/firm/ unless the issue is labelled `approved-by-fran`.
- Never change the rule schema, precedence or never-hide list without an approved ADR.
- Never use real client data, real names of real people, or external network calls in the product.
- Never hard-code text that belongs in a component's metadata.
- If you are blocked or unsure, label the issue `needs-fran` and explain in a comment. Do not guess.

## Package manager and merge policy
- Package manager is pnpm; never use npm or yarn.
- No pull request is merged unless CI is green AND it has the `review-approved` label from the reviewer agent.
- Standing rule from Fran: for PRs that touch no protected path (listed under Agent coordination), run the reviewer; if it posts `review-approved` and CI is green, merge without asking Fran. Protected-path PRs still wait for Fran.
- The main session may merge under the standing rule, and in no other case without Fran.

## Agent coordination
- The main session coordinates only: it never edits files directly. Review findings are routed back to the owning agent to fix.
- Under the standing rule, agents may merge a PR that touches no protected path after: (1) the `review-approved` label is applied by the reviewer agent, AND (2) CI is green.
- Agents must NOT merge PRs that touch any of these protected paths — those require Fran to merge manually:
  - rules/regulatory/
  - rules/firm/
  - packages/rules/schemas/
  - .github/workflows/
  - .github/CODEOWNERS
  - CLAUDE.md
  - .claude/agents/
  - docs/adr/
