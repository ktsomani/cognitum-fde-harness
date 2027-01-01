---
name: acme-reliability-settings
title: "Acme: set a cache time, retry or rate limit"
summary: Current cache TTL, retry policy and per-merchant rate limits for Acme Payments.
keywords: ["cache", "caching", "TTL", "retry", "backoff", "jitter", "transient failure", "rate limit", "429", "throttled"]
---

**Scope:** Caches, retries and `src/rateLimits.ts` in the Acme Payments service.
**Owner:** Platform reliability team.

# When to fire

You are adding or changing an in-process cache or its TTL, retrying something that can fail temporarily, or changing a rate limit because a merchant is throttled (429) in the Acme Payments service.

# Steps

1. Cache config for 5 minutes (300000 ms). This replaces the older 60s rule from PR #112 for config caches. (PR #149)
2. Retry with exponential backoff, random jitter and a bounded number of attempts. (PR #113)
3. To raise a limit for one merchant, add a `merchantOverrides` entry capped at 5x the default. Never raise `defaultLimits`. (PR #125)

# Checks

- A config cache uses 300000 ms, not `CACHE_TTL_MS` (60s).
- The retry delay grows, includes randomness, and stops.
- `defaultLimits` is unchanged, and the override is at most 5x.

# Failure modes

- A 60s config cache saturated the database in May (PR #149).
- Fixed delays make every worker retry together (PR #113). Exponential without jitter was also rejected (PR #160).
- Raising the default to unblock one merchant raised it for all of them (PR #125).

# Why it works

These settings protect a shared database and provider. Synchronised or unlimited load is what took them down before.
