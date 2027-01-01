---
name: acme-money-values
title: "Acme: show an amount or write to the ledger"
summary: Currency formatting and ledger timestamps for Acme Payments.
keywords: ["receipt", "currency", "price", "amount", "invoice", "format money", "ledger", "billing_ledger", "timestamp"]
---

**Scope:** Receipts, emails, invoices and `billing_ledger` in the Acme Payments service.
**Owner:** Finance engineering team.

# When to fire

You are turning an amount into text a customer sees (receipt, email, invoice), or writing a `billing_ledger` row, in the Acme Payments service.

# Steps

1. Format amounts with `formatMoney(amountMinor, currency)`. (PR #143)
2. Do not add callers of `legacyFormatCurrency()`. It is deprecated, and the older PR #103 rule that recommended it no longer applies. (PR #143)
3. Set `billing_ledger.recorded_at` to UTC epoch milliseconds with `Date.now()`. Not seconds, ISO strings or local time. (PR #107)

# Checks

- A EUR amount does not show a dollar sign.
- `recorded_at` is a 13-digit number.

# Failure modes

- `legacyFormatCurrency()` hardcodes USD, so EUR refunds showed a dollar sign (PR #143). A later invoice footer repeated it (PR #158).
- Ledger rows in seconds made finance reconcile against 1970 (PR #107).

# Why it works

Merchants use many currencies, and finance joins the ledger on milliseconds.
