# Definition of done

A pull request is done when:

1. It references one issue and meets that issue's acceptance criteria.
2. Tests cover the change and all tests pass.
3. No mandatory rule (regulatory layer or never-hide list) is violated for any persona.
4. No hard-coded user-facing text outside component metadata.
5. New or changed components have Storybook stories and pass the accessibility check.
6. Any design decision is recorded in an ADR or the pull request description.
7. The reviewer agent has approved it.
8. Root `pnpm test` passes from a clean clone (no install state left over from development).

An issue whose deliverable is a document is done only when that document is on main.
