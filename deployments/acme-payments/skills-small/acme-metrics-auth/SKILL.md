---
name: acme-metrics-auth
title: "Acme: change who can reach metrics"
summary: "Keep `GET /metrics` wrapped in `requireAuth`."
keywords: ["metrics", "auth", "401", "monitoring"]
---

**Scope:** Log lines and `src/middleware/auth.ts` in the Acme Payments service.
**Owner:** Security team.

# When to fire

You are changing authentication in the Acme Payments service, for example because a monitoring tool gets 401s.

# Steps

1. Keep `GET /metrics` wrapped in `requireAuth`. (PR #122)
2. Give a scraper its own token instead of opening the route. (PR #122)

# Checks

- A request to `/metrics` with no token, or a wrong one, is still refused.

# Failure modes

- Removing auth to fix Grafana 401s would have exposed merchant volumes to the internet (PR #122).

# Why it works

Metrics reveal merchant volumes.
