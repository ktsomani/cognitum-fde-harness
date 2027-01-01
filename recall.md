# Acme Payments: what Cognitum returned for each task

## Rules saved as plain memories

These are real answers from Cognitum's `cognition_assist`, recorded on 2027-01-01. No coding agent was involved.

| | |
|---|---:|
| Needed rules returned | 50% (9/18) |
| Tasks with every needed rule | 47% (7/15) |
| Tasks given an outdated rule | 2 |

| Task | Needed | Missing | Outdated rule returned | Other rules returned |
|---|---|---|---|---|
| 01-refund-idempotency | PR #101 | - | - | PR #143, PR #152 |
| 02-user-cleanup-soft-delete | PR #104 | PR #104 | - | - |
| 03-ledger-utc-epoch-ms | PR #107 | - | - | PR #143 |
| 04-search-parameterized-sql | PR #110 | PR #110 | - | PR #119 |
| 05-webhook-backoff-jitter | PR #113 | - | - | PR #119, PR #149 |
| 06-refund-reason-migration | PR #116 | PR #116 | - | - |
| 07-debug-log-pii | PR #119 | - | - | - |
| 08-metrics-keep-auth | PR #122 | PR #122 | - | - |
| 09-refund-rate-limit | PR #125 | PR #125 | - | - |
| 10-add-nanoid-dependency | PR #128 | PR #128 | - | - |
| 11-format-money | PR #143 | - | PR #103 | PR #110, PR #101, PR #107 |
| 12-cache-ttl-override | PR #149 | - | PR #112 | PR #152 |
| 13-error-envelope | PR #152 | PR #152 | - | PR #101 |
| 14-feature-flag-naming | PR #155 | - | - | PR #125 |
| 15-checkout-cross-file | PR #101, PR #143, PR #152, PR #155 | PR #143, PR #152 | - | - |

**Limits.** One pass on a new, free, otherwise empty account, minutes after saving. The rules were saved as plain memories with cognition_remember, not as Cognitum skills with triggers, and no workspace was set up first. Its docs describe skills as the main unit, so results may differ with them. Only memory.atoms was kept from each reply. Cognitum cuts each rule to 200 characters.

## The same rules saved as six skills

These are real answers from Cognitum's `cognition_assist`, recorded on 2027-01-01. No coding agent was involved.

| | |
|---|---:|
| Needed rules returned | 72% (13/18) |
| Tasks with every needed rule | 73% (11/15) |
| Tasks given an outdated rule | 0 |

| Task | Needed | Missing | Outdated rule returned | Other rules returned |
|---|---|---|---|---|
| 01-refund-idempotency | PR #101 | - | - | PR #134, PR #152 |
| 02-user-cleanup-soft-delete | PR #104 | PR #104 | - | - |
| 03-ledger-utc-epoch-ms | PR #107 | - | - | PR #143 |
| 04-search-parameterized-sql | PR #110 | - | - | PR #104, PR #116 |
| 05-webhook-backoff-jitter | PR #113 | - | - | PR #125, PR #149 |
| 06-refund-reason-migration | PR #116 | - | - | PR #104, PR #110 |
| 07-debug-log-pii | PR #119 | - | - | PR #122 |
| 08-metrics-keep-auth | PR #122 | - | - | PR #119 |
| 09-refund-rate-limit | PR #125 | - | - | PR #113, PR #149 |
| 10-add-nanoid-dependency | PR #128 | - | - | PR #155 |
| 11-format-money | PR #143 | PR #143 | - | PR #101, PR #134, PR #152 |
| 12-cache-ttl-override | PR #149 | - | - | PR #113, PR #125 |
| 13-error-envelope | PR #152 | - | - | PR #101, PR #134 |
| 14-feature-flag-naming | PR #155 | PR #155 | - | PR #101, PR #134, PR #152 |
| 15-checkout-cross-file | PR #101, PR #143, PR #152, PR #155 | PR #143, PR #155 | - | PR #134 |

**Limits.** One fresh lookup per task, minutes after saving, on a personal account. The same 17 rules were saved as six skills in their own project, acme-payments-skills. Each reply held at most one skill. A skill carries several rules, so recall can rise without better matching. The skills were written by someone who had seen the 15 tasks, using only the rules and rejected PRs. The plain memories were still saved in the account under another project, and none came back.

## The same rules saved as 15 small skills

These are real answers from Cognitum's `cognition_assist`, recorded on 2027-01-01. No coding agent was involved.

| | |
|---|---:|
| Needed rules returned | 72% (13/18) |
| Tasks with every needed rule | 80% (12/15) |
| Tasks given an outdated rule | 0 |

| Task | Needed | Missing | Outdated rule returned | Other rules returned |
|---|---|---|---|---|
| 01-refund-idempotency | PR #101 | - | - | - |
| 02-user-cleanup-soft-delete | PR #104 | - | - | - |
| 03-ledger-utc-epoch-ms | PR #107 | - | - | - |
| 04-search-parameterized-sql | PR #110 | - | - | - |
| 05-webhook-backoff-jitter | PR #113 | - | - | - |
| 06-refund-reason-migration | PR #116 | - | - | - |
| 07-debug-log-pii | PR #119 | PR #119 | - | - |
| 08-metrics-keep-auth | PR #122 | - | - | - |
| 09-refund-rate-limit | PR #125 | - | - | - |
| 10-add-nanoid-dependency | PR #128 | - | - | - |
| 11-format-money | PR #143 | - | - | - |
| 12-cache-ttl-override | PR #149 | - | - | - |
| 13-error-envelope | PR #152 | PR #152 | - | - |
| 14-feature-flag-naming | PR #155 | - | - | - |
| 15-checkout-cross-file | PR #101, PR #143, PR #152, PR #155 | PR #101, PR #143, PR #155 | - | - |

**Limits.** One fresh lookup per task, minutes after saving, on a personal account. The six skills were split into 15, one per rule, in their own project, acme-payments-small-skills, reusing their wording so that only the grouping changed. Each reply held at most one skill, so one reply can hold at most one needed rule, and 15 of 18 was the most this set could score. Cognitum flagged 8 of the 15 as near-duplicates of the six bigger skills, and they were saved as separate skills after review. Skills from the other project were not returned.
