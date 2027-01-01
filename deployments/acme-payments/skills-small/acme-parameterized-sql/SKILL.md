---
name: acme-parameterized-sql
title: "Acme: write SQL that uses input"
summary: "Pass user input through `query()` params (`$1`, `$2`)."
keywords: ["SQL", "query", "search", "filter"]
---

**Scope:** `migrations/` and SQL in `src/` of the Acme Payments service.
**Owner:** Data platform team.

# When to fire

You are writing SQL that uses someone's input (search, filter, sort) in the Acme Payments service.

# Steps

1. Pass user input through `query()` params (`$1`, `$2`). Never interpolate or concatenate it into SQL text. (PR #110)

# Checks

- No SQL string contains `${...}` or `+` with user input, ORDER BY included.

# Failure modes

- Template strings and concatenated ORDER BY are injectable (PR #110, PR #140).

# Why it works

Input passed as a param is never run as SQL.
