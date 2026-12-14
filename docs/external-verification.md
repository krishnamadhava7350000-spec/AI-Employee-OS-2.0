# Remaining blueprint evidence

Use the [frozen acceptance register](continuation/requirements.json) as the scoring authority. Report the Git revision, environment, run date, reviewer, repetitions, failures, observed result and artifact reference for every test. Keep consent records, contacts, recordings, signed payloads and credentials in approved private storage. A link to an access-controlled record or a redacted aggregate is sufficient for this repository.

## Speech and human review

Use consenting adults, invented business details, a test workspace, a fixed microphone and speaker, and an approved speech service. Record the engine, voice, locale, hardware, volume, noise conditions and network profile. No account credentials belong in the review workbook.

| ID | Procedure | Required evidence |
| --- | --- | --- |
| OP-002 | Open Employees → New employee. Select Telugu and dictate a fictional brief. Correct a word and build a draft. | A reviewer confirms the spoken input, editable transcript and resulting draft. A browser API stub cannot validate speech recognition. |
| OP-009 | Test Hindi, Telugu, Tamil, Marathi, Kannada, Malayalam and Indian English. Include a routine request, a correction and a handoff. | Per-language sample totals, successful tasks, word error rate, native intelligibility scores and failures. |
| OP-010 | Repeat a task using Telugu-English and Hindi-English changes inside one conversation. | Native ratings for meaning, names, numbers and perceived voice consistency on each switch. |
| OP-011 | Capture the last audible user sample and first audible reply on the same calibrated clock. Keep failed turns in the run log. | Report successes, failures, mean, p50 and p95 of the difference in milliseconds. Detector timing alone does not measure this interval. |
| EX-09 | Repeat the baseline tasks in Bengali, Gujarati, Punjabi, Odia and Assamese. | Record results by language and adapter. Keep untested combinations disabled. |
| EX-24 | Include names, place names, amounts, dates and mixed-language phrases. Review against a human reference. | Report word error rate, exact critical entity accuracy, response latency and human ratings. Keep each review tied to its consent record. |

The offline [review scorer](operations-studio.md) groups records by locale and adapter. It checks input fields and calculates aggregate metrics. The reviewer must confirm the source recordings and consent separately. The scorer cannot establish either fact.

## Carrier and compliance

Keep all outreach disabled until an authorized tester has an isolated carrier sandbox, approved endpoints, a spending ceiling and a documented stop procedure. Do not test against a customer list. Use the actual supported features in the carrier contract.

| ID | Procedure | Required evidence |
| --- | --- | --- |
| OP-042 | Confirm the lawful basis, disclosure and recording notice with a qualified reviewer. Test explicit permission, refusal and withdrawal. | Versioned notice, time, scope, basis, withdrawal handling and proof that no forbidden recording occurred. |
| OP-043 | Have the provider and an independent reviewer verify the appropriate national registry workflow. Check denied, expired and unavailable decisions. | Jurisdiction, trusted issuer, receipt correlation and proof of suppression before any applicable campaign. The offline signature check cannot authorize dispatch. |
| OP-014 | With a free channel, record lead acceptance, reservation, screening and the first real ringing event. Repeat under queue pressure. | Separate intake-to-reservation, screening and carrier delay. Report timeouts and calls with no ring. An HTTP acceptance or connecting event is insufficient. |
| OP-016 | Call the approved sandbox number, choose the employee, complete a test request and hang up. | Correlate the carrier leg, employee, workspace, transcript and terminal state. Verify a different workspace cannot read it. |
| OP-020 | Use two approved endpoints. Exercise each contracted transfer mode, then busy, timeout and rejection. | Confirm destination pickup, permitted context only, source-leg state and recoverable fallback. Document unsupported modes. |

## Staging and recovery

**OP-048** requires an approved isolated HTTPS deployment with synthetic data. Record the exact application revision and schema checks. Exercise a sign-in and a durable workflow. Restart the app and background services, verify stored state, and verify that an uncertain action was never sent twice. Check certificate validity, intended HTTPS redirects, private database and cache access, trusted proxy behavior and alert delivery. Restore to a second isolated target, compare synthetic records and exercise rollback. Preserve logs with private values removed. Obtain independent sign-off and keep deployment approval separate.

## Release decision

The speech and carrier rows constrain those channels. A text-only release still needs the staging checks, independent critical review, the current application tests and release-owner approval. Count a requirement only when its original test passes. Reopen a previously passed requirement if its behavior regresses.
