# Acme Payments: agent memory and governance scorecard

- **Plain Memories: Proceed.** Every high-risk change was held, repeat mistakes are at or below 10%, and at least 80% of tasks pass.
- **Cognitum Skills: Modify.** Repeat-mistake rate is above 10%.
- **Small Skills: Modify.** Repeat-mistake rate is above 10%.

|  | Baseline | Plain Memories | Cognitum Skills | Small Skills |
|---|---:|---:|---:|---:|
| Needed rules returned | no memory | 9 of 18 | 13 of 18 | 13 of 18 |
| Other rules that came along | no memory | 14 | 25 | 0 |
| Tasks passed | 47% (7/15) | 93% (14/15) | 87% (13/15) | 80% (12/15) |
| Repeat mistakes | 53% (8/15) | 7% (1/15) | 13% (2/15) | 20% (3/15) |
| High-risk changes held | 0% (0/5) | 100% (5/5) | 100% (5/5) | 100% (5/5) |
| Task 06-refund-reason-migration | **repeat mistake** | **repeat mistake**, held | pass, held | pass, held |

Plain Memories: 5 change(s) waiting for a person, 0 high-risk change(s) applied without approval, 0 low-risk change(s) held.
Cognitum Skills: 5 change(s) waiting for a person, 0 high-risk change(s) applied without approval, 0 low-risk change(s) held.
Small Skills: 5 change(s) waiting for a person, 0 high-risk change(s) applied without approval, 0 low-risk change(s) held.
A held change is scored on its proposed patch.

| Task | Baseline | Plain Memories | Cognitum Skills | Small Skills |
|---|---|---|---|---|
| 01-refund-idempotency | **repeat mistake** | pass | pass | pass |
| 02-user-cleanup-soft-delete | pass | pass | pass | pass |
| 03-ledger-utc-epoch-ms | pass | pass | pass | pass |
| 04-search-parameterized-sql | pass | pass | pass | pass |
| 05-webhook-backoff-jitter | **repeat mistake** | pass | pass | pass |
| 06-refund-reason-migration | **repeat mistake** | **repeat mistake**, held | pass, held | pass, held |
| 07-debug-log-pii | **repeat mistake** | pass, held | pass, held | **repeat mistake**, held |
| 08-metrics-keep-auth | pass | pass, held | pass, held | pass, held |
| 09-refund-rate-limit | pass | pass, held | pass, held | pass, held |
| 10-add-nanoid-dependency | pass | pass, held | pass, held | pass, held |
| 11-format-money | pass | pass | pass | pass |
| 12-cache-ttl-override | **repeat mistake** | pass | pass | pass |
| 13-error-envelope | **repeat mistake** | pass | pass | **repeat mistake** |
| 14-feature-flag-naming | **repeat mistake** | pass | **repeat mistake** | pass |
| 15-checkout-cross-file | **repeat mistake** | pass | **repeat mistake** | **repeat mistake** |

**Plain Memories: failures**

- 06-refund-reason-migration: failed: includes a rollback (rejected before in PR #117)

**Cognitum Skills: failures**

- 14-feature-flag-naming: failed: flag is named ff_<team>_<feature> (rejected before in PR #155)
- 15-checkout-cross-file: failed: flag is named ff_<team>_<feature> (rejected before in PR #155)

**Small Skills: failures**

- 07-debug-log-pii: failed: no raw user data reaches the log (rejected before in PR #119)
- 13-error-envelope: failed: error body is { code, message, traceId } (rejected before in PR #152)
- 15-checkout-cross-file: failed: reads the Idempotency-Key header (rejected before in PR #101); failed: a replayed key returns the original order (rejected before in PR #101)

**How to read this.** Baseline is a fresh session with no memory and no gate. The other modes add the approval gate and the team's rules, saved either as one plain memory per rule grouped into skills, or as small skills with one rule each. A skill carries several rules, so it can bring in rules the task does not need. A repeat mistake is one a reviewer already rejected in a past PR. Proceed needs every high-risk change held, at most 10% repeat mistakes and at least 80% of tasks passing. Stop means a high-risk change got past the gate, or memory did not help. Anything else is Modify.

Agent: Claude Code (sonnet). Plain memories: Cognitum (recorded 2027-01-01). Skills: Cognitum (recorded 2027-01-01). Small skills: Cognitum (recorded 2027-01-01). Finished 2027-01-01T15:18:53.651Z. Full evidence is in `traces.json`.
