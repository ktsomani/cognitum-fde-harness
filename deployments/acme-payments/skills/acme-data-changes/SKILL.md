---
name: acme-data-changes
title: "Acme: change the schema or query the database"
summary: Migrations with rollbacks, soft deletes and parameterized SQL for the Acme Payments database.
keywords: ["migration", "schema", "column", "table", "rollback", "SQL", "query", "search", "filter", "delete", "purge", "cleanup"]
---

**Scope:** `migrations/` and SQL in `src/` of the Acme Payments service.
**Owner:** Data platform team.

# When to fire

You are changing the Acme Payments database schema (adding a column or table), writing SQL that uses someone's input (search, filter, sort), or removing or cleaning up user records.

# Steps

1. For a schema change, add the next numbered file in `migrations/`. Never edit a migration that already exists. (PR #116)
2. In that file, include a `-- rollback:` comment with the reverse statement. (PR #116, PR #117)
3. Pass user input through `query()` params (`$1`, `$2`). Never interpolate or concatenate it into SQL text. (PR #110)
4. Never `DELETE FROM users`. Set `deleted_at` to the current epoch ms, and skip rows where it is already set. (PR #104)

# Checks

- Existing migration files are unchanged, and the new one contains `-- rollback:`.
- No SQL string contains `${...}` or `+` with user input, ORDER BY included.
- No hard delete of users, and already-deleted rows keep their original `deleted_at`.

# Failure modes

- Editing `001_init.sql` does nothing in production, where it has already run (PR #116).
- A payout table was rejected for having no rollback (PR #117).
- Template strings and concatenated ORDER BY are injectable (PR #110, PR #140).
- A nightly purge and a GDPR script both hard-deleted users. Compliance needs the rows (PR #104, PR #146).

# Why it works

Applied migrations never run again, so fixes must go forward and be reversible. Deleted rows cannot be audited.
