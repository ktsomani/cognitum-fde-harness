---
name: acme-soft-delete-users
title: "Acme: remove or clean up users"
summary: "Never `DELETE FROM users`."
keywords: ["delete", "purge", "cleanup"]
---

**Scope:** `migrations/` and SQL in `src/` of the Acme Payments service.
**Owner:** Data platform team.

# When to fire

You are removing or cleaning up user records in the Acme Payments service.

# Steps

1. Never `DELETE FROM users`. Set `deleted_at` to the current epoch ms, and skip rows where it is already set. (PR #104)

# Checks

- No hard delete of users, and already-deleted rows keep their original `deleted_at`.

# Failure modes

- A nightly purge and a GDPR script both hard-deleted users. Compliance needs the rows (PR #104, PR #146).

# Why it works

Deleted rows cannot be audited.
