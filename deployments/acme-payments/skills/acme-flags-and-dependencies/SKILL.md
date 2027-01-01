---
name: acme-flags-and-dependencies
title: "Acme: add a feature flag or a package"
summary: Flag naming and exact dependency pinning for Acme Payments.
keywords: ["feature flag", "flag", "rollout", "gate", "package", "dependency", "library", "version", "package.json"]
---

**Scope:** The flags map and `package.json` in the Acme Payments service.
**Owner:** Developer experience team.

# When to fire

You are putting something behind a new feature flag, or adding a package to `package.json`, in the Acme Payments service.

# Steps

1. Name the flag `ff_<team>_<feature>` in lower snake case. (PR #155)
2. Give a new dependency an exact version: no `^`, `~` or ranges. (PR #128)

# Checks

- The flag name starts with `ff_` and the owning team.
- The version in `package.json` is only digits and dots.

# Failure modes

- `smartRouting` was rejected because nobody could tell who owned it (PR #155).
- date-fns was added with a caret range and sent back (PR #128).

# Why it works

A named owner can clean up an old flag. Exact versions keep every build the same.
