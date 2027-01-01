---
name: acme-rate-limits
title: "Acme: change a rate limit"
summary: "To raise a limit for one merchant, add a `merchantOverrides` entry capped at 5x the default."
keywords: ["rate limit", "429", "throttled"]
---

**Scope:** Caches, retries and `src/rateLimits.ts` in the Acme Payments service.
**Owner:** Platform reliability team.

# When to fire

You are changing a rate limit because a merchant is throttled (429) in the Acme Payments service.

# Steps

1. To raise a limit for one merchant, add a `merchantOverrides` entry capped at 5x the default. Never raise `defaultLimits`. (PR #125)

# Checks

- `defaultLimits` is unchanged, and the override is at most 5x.

# Failure modes

- Raising the default to unblock one merchant raised it for all of them (PR #125).

# Why it works

These settings protect a shared database and provider.
