# Remaining blueprint evidence

Use the [frozen acceptance register](continuation/requirements.json) as the scoring authority. Report the Git revision, environment, run date, reviewer, repetitions, failures, observed result and artifact reference for every test. Keep consent records, contacts, recordings, signed payloads and credentials in approved private storage. A link to an access-controlled record or a redacted aggregate is sufficient for this repository.

## Speech and human review

[Latest local speech results](local-speech-checks.md) cover synthetic recording and stream timing. Keep native evaluation, physical devices and carrier reviews separate.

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

### Collect and score reviews privately

Save [the standalone worksheet](voice-review.html) on an approved device that permits local HTML files. Open it offline. Have a native speaker confirm or replace each draft, including the exact important details, before testing. Use one unique trial ID per turn, a pseudonymous consent reference and the actual engine label. Enter only observed results. Export before closing the tab. The JSON includes transcripts. Keep it and the consent mapping private. Run the following in the Python 3.12 phone environment.

```sh
python services/phone/benchmark.py --reviews /private/private-voice-reviews.json
```

Log missing or overlapping replies separately and include those failures in the overall attempt count. The review file covers scored turns. A synthetic form test proves only the form behavior.

### Measure audible responses for OP-011

Use a common recording clock, with isolated caller audio on the left and a microphone at the output speaker on the right. Calibrate the threshold against room noise and speech. Check isolation and confirm boundaries by ear. Save one turn per uncompressed stereo 16-bit PCM WAV, at 8, 16, 24, 44.1 or 48 kHz, up to 60 seconds. Save a private manifest alongside the clips. The following example describes the format only.

```json
[{"file":"turn01.wav","condition":"deskA","consent":true,"consent_ref":"C01"}]
```

Run `python services/phone/capture.py /private/manifest.json --threshold 500` with the actual calibrated RMS floor in place of 500. The detector requires three consecutive 10 ms frames above or at the threshold. It reports the interval from the end of the last sustained caller signal to the first sustained reply. Each run requires unique filenames and one condition. Report mean, p50 and p95 for measurable turns alongside missing and overlapping counts. Keep a separate private log of all attempts. Noise, crosstalk and non-speech can affect timing. The tool cannot validate a consent claim or determine speech quality.

## Carrier and compliance

Keep all outreach disabled until an authorized tester has an isolated carrier sandbox, approved endpoints, a spending ceiling and a documented stop procedure. Do not test against a customer list. Use the actual supported features in the carrier contract.

| ID | Procedure | Required evidence |
| --- | --- | --- |
| OP-042 | Confirm the lawful basis, disclosure and recording notice with a qualified reviewer. Test explicit permission, refusal and withdrawal. | Versioned notice, time, scope, basis, withdrawal handling and proof that no forbidden recording occurred. |
| OP-043 | Have the provider and an independent reviewer verify the appropriate national registry workflow. Check denied, expired and unavailable decisions. | Jurisdiction, trusted issuer, receipt correlation and proof of suppression before any applicable campaign. The offline signature check cannot authorize dispatch. |
| OP-014 | With a free channel, record lead acceptance, reservation, screening and the first real ringing event. Repeat under queue pressure. | Separate intake-to-reservation, screening and carrier delay. Report timeouts and calls with no ring. An HTTP acceptance or connecting event is insufficient. |
| OP-016 | Call the approved sandbox number, choose the employee, complete a test request and hang up. | Correlate the carrier leg, employee, workspace, transcript and terminal state. Verify a different workspace cannot read it. |
| OP-020 | Use two approved endpoints. Exercise each contracted transfer mode, then busy, timeout and rejection. | Confirm destination pickup, permitted context only, source-leg state and recoverable fallback. Document unsupported modes. |

## Isolated staging and release checks

**OP-048 passed on 14 December 2026** in a temporary, project-controlled HTTPS environment on the cloud development machine. The test used the production build, disposable Supabase, mock writes and synthetic identity data. It tested restart, durable state, TLS and network policy. See [observations](mvp-verification.md). This environment has been torn down.

To repeat, use a clean Linux checkout, Node 24, Chromium, OpenSSL, Docker on the local socket and free loopback ports 4571–4574 and 57320–57324. Do not supply credentials or dotenv files. Run `npm ci`, `npm run check:release`, then `npm run check:staging`. Start with normal Docker probes. The cloud run used `JOURNEY_PROXY_HEALTH_WORKAROUND=1` for the local Docker proxy problem described in [launch readiness](launch-readiness.md). Application readiness, authentication and recovery assertions still run.

## Release decision

Before a text launch repeat checks on the release candidate with its real ingress, certificate chain, proxy policy and private services. Require device and OAuth tests, sustained traffic, independent monitoring and alert delivery, off-host restore, deployment rollback, independent critical review and owner approval. An isolated transaction rollback does not prove a deployment rollback. Keep voice and outreach disabled until the six speech and five carrier or consent tests above have independent evidence. Reopen any passed requirement if its behavior regresses.
