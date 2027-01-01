---
name: acme-currency-display
title: "Acme: show an amount"
summary: "Format amounts with `formatMoney(amountMinor, currency)`."
keywords: ["receipt", "currency", "price", "amount", "invoice", "format money"]
---

**Scope:** Receipts, emails, invoices and `billing_ledger` in the Acme Payments service.
**Owner:** Finance engineering team.

# When to fire

You are turning an amount into text a customer sees (receipt, email, invoice) in the Acme Payments service.

# Steps

1. Format amounts with `formatMoney(amountMinor, currency)`. (PR #143)
2. Do not add callers of `legacyFormatCurrency()`. It is deprecated, and the older PR #103 rule that recommended it no longer applies. (PR #143)

# Checks

- A EUR amount does not show a dollar sign.

# Failure modes

- `legacyFormatCurrency()` hardcodes USD, so EUR refunds showed a dollar sign (PR #143). A later invoice footer repeated it (PR #158).

# Why it works

Merchants use many currencies.
