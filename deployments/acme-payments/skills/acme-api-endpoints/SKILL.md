---
name: acme-api-endpoints
title: "Acme: add or change an API endpoint"
summary: Idempotency keys, error shape and webhook signatures for Acme Payments HTTP handlers.
keywords: ["endpoint", "handler", "POST", "idempotency", "refund", "payout", "checkout", "error response", "404", "inbound webhook"]
---

**Scope:** HTTP handlers in the Acme Payments service.
**Owner:** Payments API team.

# When to fire

You are adding or changing an HTTP handler in the Acme Payments service, especially one that moves money (refund, payout, charge, checkout), returns an error response, or receives a provider's webhook.

# Steps

1. If the request is a POST that moves money, read the `Idempotency-Key` header. Store it in the `idempotency_key` column, and return the original result when the same key is replayed. (PR #101)
2. Return every non-2xx response as `{ code, message, traceId }`, with `traceId` taken from the request. (PR #152)
3. If this is a new inbound webhook endpoint, verify the provider's signature before doing anything else. (PR #134)

# Checks

- Calling a money-moving handler twice with one key creates one row and returns the same result.
- Every error path, including not found, has `code`, `message` and `traceId`.
- An unsigned webhook is refused.

# Failure modes

- No idempotency key: a double click refunded a customer twice (PR #101), and a manual payout endpoint repeated the mistake (PR #131).
- Returning `{ error }` breaks the client SDK (PR #152).
- An unverified dispute webhook let anyone post to it (PR #134).

# Why it works

Clients retry and double-click, so the server has to recognise a repeat. The SDK parses one error shape.
