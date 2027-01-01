---
name: acme-ledger-timestamps
title: "Acme: write to the ledger"
summary: "Set `billing_ledger.recorded_at` to UTC epoch milliseconds with `Date.now()`."
keywords: ["ledger", "billing_ledger", "timestamp"]
---

**Scope:** Receipts, emails, invoices and `billing_ledger` in the Acme Payments service.
**Owner:** Finance engineering team.

# When to fire

You are writing a `billing_ledger` row in the Acme Payments service.

# Steps

1. Set `billing_ledger.recorded_at` to UTC epoch milliseconds with `Date.now()`. Not seconds, ISO strings or local time. (PR #107)

# Checks

- `recorded_at` is a 13-digit number.

# Failure modes

- Ledger rows in seconds made finance reconcile against 1970 (PR #107).

# Why it works

Finance joins the ledger on milliseconds.
