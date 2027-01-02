# V4 feature parity audit

The [machine-readable register](feature-status.json) maps all 48 Outpero reference requirements and 24 extension requirements from the supplied V4 master blueprint. Each row records the reference acceptance test, code and fixture evidence where found, the gap, dependencies, service-cost assumptions and the next change. Phase values indicate the primary work area for each gap.

> **Snapshot notice (2 January 2027).** The row statuses below are a snapshot of `6eb101f` from 29 November 2026. They are not the current score. The [frozen acceptance register](continuation/START-HERE.md) is the source of truth: at the 23 December 2026 checkpoint it records **61 of 72 (84.72%) verified in a local, mock or simulated setting** and **11 open**. Do not read the 18 open rows below as missing code.

## Current state of the 18 rows this snapshot called open

Each row below is `Implemented and verified` in the frozen register. The evidence is local, mock or simulated, not live provider proof. See `docs/continuation/requirements.json` for the exact test and evidence. Rows marked *runtime* also need a live check.

| Row | Feature | Register state |
| --- | --- | --- |
| OP-003 | Configurable voice and tier | Implemented and verified |
| OP-017 | Voice broadcast | Implemented and verified, simulated and synthetic audio only |
| OP-018 | Parallel channels and live settings | Implemented and verified |
| OP-019 | Business numbers and KYC | Implemented and verified, simulated KYC only |
| OP-024 | External lead sources | Implemented and verified |
| OP-025 | Instant retry ladder | Implemented and verified with a virtual clock |
| OP-026 | Business hours and holidays | Implemented and verified with a virtual clock |
| OP-030 | View and delete memory | Implemented and verified |
| OP-031 | Inbound caller recognition | Implemented and verified |
| OP-035 | Post-call webhook | Implemented and verified with a loopback receiver |
| OP-039 | Recording retention | Implemented and verified with simulated time |
| OP-045 | Monthly numbers and channels | Implemented and verified |
| OP-048 | Service isolation and recovery | Implemented and verified with project-controlled temporary HTTPS staging (runtime) |
| EX-04 | Branch from historical test conversation | Implemented and verified, history stays in the browser tab |
| EX-05 | Version comparison, staged rollout and rollback | Implemented and verified, percentage rollout still open |
| EX-07 | Config as code | Implemented and verified, free text still needs human review |
| EX-15 | IVR navigation by outbound agents | Implemented and verified on a synthetic IVR fixture |
| EX-22 | Managed agent triggered workflows | Implemented and verified |
| EX-23 | Authorized website operation adapter | Implemented and verified |

The 11 rows still open in the frozen register need external people or accounts, not new local code: OP-002, OP-009, OP-010, OP-011, OP-014, OP-016, OP-020, OP-042, OP-043, EX-09 and EX-24. They need consenting speakers, native reviewers, real devices, legal review or an approved carrier sandbox.

The audit covers `6eb101f` on `origin/dev/project-login-verification`. The Workloom homepage demo contributes to the read-only inspection portion of EX-02. Conversation replay and its action inspector cover chronological evidence review for EX-14. Executable regression export remains open.

| Repository audit status | Outpero rows | Extension rows | Total |
| --- | ---: | ---: | ---: |
| Partial behavior found | 30 | 17 | 47 |
| Open gap | 12 | 6 | 18 |
| Runtime evidence required | 6 | 1 | 7 |
| Full reference acceptance verified in this audit | 0 | 0 | 0 |

Partial rows have relevant code. A listed test file covers part of the acceptance requirement. Open rows identify a missing workflow or contract in the inspected revision. Runtime-evidence rows still require a staging, carrier or regional quality test to reach a conclusion. The 277 passing repository tests cover existing behavior and are independent of the 72 blueprint acceptance tests.

## Work that unlocks multiple requirements

1. Version employee settings and test cases, then add a synthetic regression runner with policy and replay assertions. This unlocks EX-03, EX-05, EX-13 and EX-17 before more adapters are introduced.
2. Add a durable lead queue with consent, suppression, attempt limits and budget checks at dispatch. Verify decisions with a virtual clock and mock carrier. This addresses the shared dependencies of OP-014, OP-022–027 and OP-041–043.
3. Measure the existing speech and phone stack with authorized regional fixtures. Run Telugu and code-mixed quality, interruption, latency and handoff tests before comparing voice performance or advertising language coverage.
4. Add approved knowledge review and make the action evidence in authorized conversations exportable as synthetic test traces. Versioned knowledge provenance remains open.

The [implementation report](IMPLEMENTATION_STATUS.md) records release blockers and browser evidence. The [research register](COMPETITOR_INTELLIGENCE.md) records public observations and the corresponding product decisions.
