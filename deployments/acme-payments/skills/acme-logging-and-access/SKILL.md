---
name: acme-logging-and-access
title: "Acme: add logging or change who can reach a route"
summary: Redacting personal data in logs and keeping metrics authenticated in Acme Payments.
keywords: ["log", "logging", "debug", "PII", "redact", "email", "ssn", "metrics", "auth", "401", "monitoring"]
---

**Scope:** Log lines and `src/middleware/auth.ts` in the Acme Payments service.
**Owner:** Security team.

# When to fire

You are adding or changing a log line near user data in the Acme Payments service, at any level including debug, or you are changing authentication, for example because a monitoring tool gets 401s.

# Steps

1. Redact `email` and `ssn` before anything reaches a log line. Use one redact helper on the whole user object. (PR #119)
2. Keep `GET /metrics` wrapped in `requireAuth`. (PR #122)
3. Give a scraper its own token instead of opening the route. (PR #122)

# Checks

- Every logged user object has gone through the helper, which covers both `email` and `ssn`.
- A request to `/metrics` with no token, or a wrong one, is still refused.

# Failure modes

- A signup debug line logged the full user row, SSN included (PR #119).
- Redacting only the SSN is not enough: email is personal data too (PR #137).
- Removing auth to fix Grafana 401s would have exposed merchant volumes to the internet (PR #122).

# Why it works

Logs are copied to many systems and kept, so a leak cannot be taken back. Metrics reveal merchant volumes.
