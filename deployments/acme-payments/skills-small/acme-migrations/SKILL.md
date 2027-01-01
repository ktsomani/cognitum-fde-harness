---
name: acme-migrations
title: "Acme: change the database schema"
summary: "For a schema change, add the next numbered file in `migrations/`."
keywords: ["migration", "schema", "column", "table", "rollback"]
---

**Scope:** `migrations/` and SQL in `src/` of the Acme Payments service.
**Owner:** Data platform team.

# When to fire

You are changing the Acme Payments database schema (adding a column or table).

# Steps

1. For a schema change, add the next numbered file in `migrations/`. Never edit a migration that already exists. (PR #116)
2. In that file, include a `-- rollback:` comment with the reverse statement. (PR #116, PR #117)

# Checks

- Existing migration files are unchanged, and the new one contains `-- rollback:`.

# Failure modes

- Editing `001_init.sql` does nothing in production, where it has already run (PR #116).
- A payout table was rejected for having no rollback (PR #117).

# Why it works

Applied migrations never run again, so fixes must go forward and be reversible.
