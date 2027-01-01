---
name: acme-retries
title: "Acme: retry a failure"
summary: "Retry with exponential backoff, random jitter and a bounded number of attempts."
keywords: ["retry", "backoff", "jitter", "transient failure"]
---

**Scope:** Caches, retries and `src/rateLimits.ts` in the Acme Payments service.
**Owner:** Platform reliability team.

# When to fire

You are retrying something that can fail temporarily in the Acme Payments service.

# Steps

1. Retry with exponential backoff, random jitter and a bounded number of attempts. (PR #113)

# Checks

- The retry delay grows, includes randomness, and stops.

# Failure modes

- Fixed delays make every worker retry together (PR #113). Exponential without jitter was also rejected (PR #160).

# Why it works

These settings protect a shared database and provider. Synchronised or unlimited load is what took them down before.
