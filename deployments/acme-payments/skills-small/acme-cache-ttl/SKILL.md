---
name: acme-cache-ttl
title: "Acme: set a cache time"
summary: "Cache config for 5 minutes (300000 ms)."
keywords: ["cache", "caching", "TTL"]
---

**Scope:** Caches, retries and `src/rateLimits.ts` in the Acme Payments service.
**Owner:** Platform reliability team.

# When to fire

You are adding or changing an in-process cache or its TTL in the Acme Payments service.

# Steps

1. Cache config for 5 minutes (300000 ms). This replaces the older 60s rule from PR #112 for config caches. (PR #149)

# Checks

- A config cache uses 300000 ms, not `CACHE_TTL_MS` (60s).

# Failure modes

- A 60s config cache saturated the database in May (PR #149).

# Why it works

These settings protect a shared database and provider.
