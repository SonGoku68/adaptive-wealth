# Rules brief (input for the Architect)

## Separation
- A **component** says what it is: id, atomic level (atom, molecule, organism, template),
  what it renders, the data it binds to. Owned by the design system.
- A **rule** says when and how a component appears. Rules live in layers with different owners.

## Layers and precedence (highest first)
1. regulatory — owner: compliance (Fran). Human-only.
2. firm — owner: product leadership (Fran). Human-only.
3. product — owner: product owner agent, with approval.
4. cohort — owner: analytics agent, within limits.
5. client — owner: analytics agent, within limits.
6. session — the composer, for in-flight requests.

A higher layer wins. A rule may **lock** fields; no lower layer can change a locked field.

## Rule shape (illustrative)
```yaml
component: fee-disclosure
rules:
  - layer: regulatory
    applies_to: { product.type: [fund, etf, managed-portfolio] }
    set: { visibility: always, position: next-to(product.price), min_size: body }
    locked: [visibility, position, wording]
  - layer: cohort
    applies_to: { cohort: income-retiree }
    set: { expanded: true }
  - layer: client
    applies_to: { behaviour.opened_fee_detail: ">3" }
    set: { expanded: true }
```

## Tie-break within a layer
1. Narrower scope wins (more conditions in applies_to).
2. Then the newest rule version.
3. Then a fixed order by rule id. Never random.

## Decision log
Every resolved screen records, per component and field: final value, winning rule id,
layer, version, and the rules it overrode or that were blocked by a lock.

## Never-hide list (initial)
fee-disclosure, risk-warning, capital-at-risk-notice, cost-and-charges-summary.
These must be visible wherever their products appear, for every client.

## Out of bounds for any agent
Generating new components at run time. Ranking that selects a specific product for an
individual client (that would be a personal recommendation).
