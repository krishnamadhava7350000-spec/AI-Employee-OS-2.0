# V4 feature parity audit

The [machine-readable register](feature-status.json) maps all 48 Outpero reference requirements and 24 extension requirements from the supplied V4 master blueprint. Each row records the reference acceptance test, code and fixture evidence where found, the gap, dependencies, service-cost assumptions and the next change. Phase values indicate the primary work area for each gap.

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
