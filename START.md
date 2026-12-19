# Sprint 1 — start the studio

Goal for today: 6 agents, a backlog, ADR 0001 (rule schema and resolver) approved,
and a tested rules engine merged.

## 0. One-time setup (10 min)
```bash
brew install gh node
gh auth login
```

## 1. Create the repo (5 min)
```bash
cd ~/code
unzip ~/Downloads/adaptive-wealth-studio.zip
cd adaptive-wealth
git init && git add . && git commit -m "Studio charter, house rules and agents"
gh repo create adaptive-wealth --private --source=. --push
gh label create needs-fran --color D93F0B
gh label create approved-by-fran --color 0E8A16
gh label create sprint-1 --color 1D76DB
```
Edit charter.md before you go on: it is a draft.

## 2. Start Claude Code in the repo
```bash
claude
```
Type `/agents` to check that the six agents are listed.

## 3. Product Owner: the backlog (15 min)
> Use the product-owner agent. Read charter.md, CLAUDE.md and docs/. Write docs/brief.md, then create GitHub issues for Sprints 1 and 2 (Sprint 1: monorepo scaffold, rule schema and resolver, CI basics; Sprint 2: component library, synthetic data API, renderer, five capabilities). Label each with its owning role and sprint.

Check the issues on GitHub. Send vague ones back.

## 4. Architect: ADR 0001 (20 min)
> Use the architect agent. From docs/rules-brief.md write docs/adr/0001-rules-engine.md: the component and rule JSON Schemas, the resolver algorithm (layers, precedence, locks, tie-break), the decision-log format, and a worked fee-disclosure example with the tests that prove it.

Read it. Approve by changing "Status" to "Accepted", or ask for changes.

## 5. Engineer: scaffold + resolver (40–60 min)
> Use the engineer agent. Take the Sprint 1 scaffold issue, then the rules engine issue: implement packages/rules exactly as ADR 0001 in TypeScript with tests, including one proving that no lower layer can change a locked field. Open a pull request for each.

## 6. Reviewer (10 min)
> Use the reviewer agent to review the open pull requests.

If it approves and tests are green, merge.

## 7. Prove the control
Ask the engineer agent to add a cohort rule that hides fee-disclosure. The tests must fail.

Sprint 1 is done when that last step fails for the right reason.
