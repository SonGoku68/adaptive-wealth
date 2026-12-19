# Studio charter — Adaptive Wealth

DRAFT. Fran: edit this in 5 minutes. Everything the agents do starts here.

## Mission
Build an adaptive wealth app whose screens are composed for each client from a
governed library of components, using layered rules, so the experience changes
by parameter, never by hand-built screens.

## The product
- Home: portfolio overview.
- Four capabilities around it: performance, explore new assets, payments, goals.
- Screens are layout specs resolved by the rules engine and rendered only from library components.

## Success metric (one)
Task completion rate of simulated clients, by cohort, with zero mandatory-rule violations.

## Out of scope
Real clients, real money, real market data, anything that contacts the outside world.

## Accountability
Fran is the accountable owner. Each agent owns what its charter in .claude/agents/ says.

## Always needs Fran's approval
- New epics or scope changes
- Any change to rules/regulatory/ or rules/firm/
- Changes to the rule schema, precedence or the never-hide list
- New component types
- Merging anything when CI is red

## Agents may do alone
- Work on branches, open pull requests, write tests
- Variants of existing components
- Cohort and client rule changes that pass CI (from Sprint 4)
