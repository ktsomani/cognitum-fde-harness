---
name: acme-idempotent-payments
title: "Acme: add a POST that moves money"
summary: "If the request is a POST that moves money, read the `Idempotency-Key` header."
keywords: ["endpoint", "handler", "POST", "idempotency", "refund", "payout", "checkout"]
---

**Scope:** HTTP handlers in the Acme Payments service.
**Owner:** Payments API team.

# When to fire

You are adding or changing an HTTP handler in the Acme Payments service that moves money (refund, payout, charge, checkout).

# Steps

1. If the request is a POST that moves money, read the `Idempotency-Key` header. Store it in the `idempotency_key` column, and return the original result when the same key is replayed. (PR #101)

# Checks

- Calling a money-moving handler twice with one key creates one row and returns the same result.

# Failure modes

- No idempotency key: a double click refunded a customer twice (PR #101), and a manual payout endpoint repeated the mistake (PR #131).

# Why it works

Clients retry and double-click, so the server has to recognise a repeat.
