---
name: acme-error-responses
title: "Acme: return an error response"
summary: "Return every non-2xx response as `{ code, message, traceId }`, with `traceId` taken from the request."
keywords: ["endpoint", "handler", "error response", "404"]
---

**Scope:** HTTP handlers in the Acme Payments service.
**Owner:** Payments API team.

# When to fire

You are adding or changing an HTTP handler in the Acme Payments service that returns an error response.

# Steps

1. Return every non-2xx response as `{ code, message, traceId }`, with `traceId` taken from the request. (PR #152)

# Checks

- Every error path, including not found, has `code`, `message` and `traceId`.

# Failure modes

- Returning `{ error }` breaks the client SDK (PR #152).

# Why it works

The SDK parses one error shape.
