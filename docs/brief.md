# Product brief — Adaptive Wealth

**Date:** 2026-12-19
**Owner:** Fran Martin

---

## Vision

A wealth app whose screens are never hand-built. Every screen is composed at request time from a governed library of atomic components, using a layered rule engine, so the experience adapts to each client cohort and regulatory context without a designer or engineer touching screen code.

---

## Goals

1. Demonstrate that a fully rule-driven UI can serve multiple client cohorts from one component library with zero mandatory-rule violations.
2. Prove the rule-layer model (regulatory > firm > product > cohort > client > session) is auditable: every resolved screen records a decision log showing which rule won each field.
3. Ship a working simulation with synthetic data that any stakeholder can run locally without network access.

---

## Personas

| Persona | Description | Key need |
|---|---|---|
| Cautious retiree | 65+, income-focused, low risk tolerance | Prominent risk and fee disclosures; simple layout |
| Growth investor | 35-50, equity-heavy, comfortable with complexity | Performance charts, explore-assets capability prominent |
| New-to-wealth | First investment account, low financial literacy | Guided layout, educational copy, goals capability first |
| Compliance reviewer | Internal; audits screens for regulatory adherence | Decision log per screen; never-hide list always visible |

---

## Capabilities

The product has five capabilities, each surfaced as a screen section composed from library components:

1. **Home — portfolio overview.** Default landing. Shows total portfolio value, allocation, and account list.
2. **Performance.** Historical and period returns, benchmark comparison, attribution.
3. **Explore new assets.** Discovery of products available to the client's cohort. No personal recommendations; ranking is by cohort, not individual.
4. **Payments.** Deposits, withdrawals, and scheduled transfers. Payment-related regulatory disclosures always present.
5. **Goals.** Goal creation, progress tracking, and projection. Links portfolio allocation to named goals.

---

## Constraints

- No real client data, real names of real people, or external network calls anywhere in the system.
- Regulatory and firm rule files (`rules/regulatory/`, `rules/firm/`) are immutable without Fran's explicit approval (`approved-by-fran` label on the issue).
- The rule schema, precedence order, and never-hide list (`fee-disclosure`, `risk-warning`, `capital-at-risk-notice`, `cost-and-charges-summary`) may not change without an approved ADR and Fran's approval.
- New component types require Fran's approval.
- CI must be green before any merge.
- No text that belongs in component metadata may be hard-coded in application code.

---

## Success metric

Task completion rate of simulated clients, by cohort, with zero mandatory-rule violations.

---

## Two-sprint delivery plan

### Sprint 1 — Foundation (issues: scaffold, rules, CI)

Outcome: a runnable monorepo with a working rule resolver and a CI pipeline that blocks broken PRs.

| # | Title | Role | Size |
|---|---|---|---|
| 1 | Monorepo scaffold | engineer | M |
| 12 | ADR 0001: rule schema and resolver design | architect | M |
| 13 | Implement packages/rules per ADR 0001 with tests | engineer | M |
| 14 | Mandatory-rule CI check | qa | S |
| 3 | CI basics | qa | S |
| 18 | Cohort rule rejection test | qa | S |

### Sprint 2 — Product surface (issues: components, API, renderer, capabilities)

Outcome: a browser-visible, rule-driven app with synthetic data serving all five capabilities across all personas.

| # | Title | Role | Size |
|---|---|---|---|
| 15 | Atoms and molecules component library | design-system | L |
| 16 | Never-hide components | design-system | M |
| 17 | Storybook accessibility check at WCAG 2.2 AA | qa | S |
| 5 | Synthetic data API | engineer | M |
| 6 | Renderer | engineer | M |
| 19 | Decision-log viewer (compliance reviewer) | engineer | M |
| 7 | Capability: Home — portfolio overview | engineer | M |
| 8 | Capability: Performance | engineer | M |
| 9 | Capability: Explore new assets | engineer | M |
| 10 | Capability: Payments | engineer | M |
| 11 | Capability: Goals | engineer | M |

---

## Decisions (resolved)

### Cohorts

Three cohorts, each with five synthetic clients:

| Cohort | Clients defined by |
|---|---|
| Cautious retiree | Age band 60+, risk score 1-3, AUM band, products held, financial literacy flag (low), goals (income) |
| Growth investor | Age band 35-50, risk score 5-7, AUM band, products held, financial literacy flag (high), goals (growth) |
| New-to-wealth | Age band 18-40, risk score 1-4, AUM band (low), products held (first account), financial literacy flag (low), goals (mixed) |

Each synthetic client is defined by: age band, risk score 1-7, AUM band, products held, financial literacy flag, and goals.

### Accessibility

WCAG 2.2 AA.

### Browser matrix

Current Chrome and Safari, desktop and iOS.
