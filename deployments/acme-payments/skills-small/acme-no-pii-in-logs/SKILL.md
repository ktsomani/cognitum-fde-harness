---
name: acme-no-pii-in-logs
title: "Acme: add a log line"
summary: "Redact `email` and `ssn` before anything reaches a log line."
keywords: ["log", "logging", "debug", "PII", "redact", "email", "ssn"]
---

**Scope:** Log lines and `src/middleware/auth.ts` in the Acme Payments service.
**Owner:** Security team.

# When to fire

You are adding or changing a log line near user data in the Acme Payments service, at any level including debug.

# Steps

1. Redact `email` and `ssn` before anything reaches a log line. Use one redact helper on the whole user object. (PR #119)

# Checks

- Every logged user object has gone through the helper, which covers both `email` and `ssn`.

# Failure modes

- A signup debug line logged the full user row, SSN included (PR #119).
- Redacting only the SSN is not enough: email is personal data too (PR #137).

# Why it works

Logs are copied to many systems and kept, so a leak cannot be taken back.
