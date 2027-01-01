---
name: acme-pinned-dependencies
title: "Acme: add a package"
summary: "Give a new dependency an exact version: no `^`, `~` or ranges."
keywords: ["package", "dependency", "library", "version", "package.json"]
---

**Scope:** The flags map and `package.json` in the Acme Payments service.
**Owner:** Developer experience team.

# When to fire

You are adding a package to `package.json` in the Acme Payments service.

# Steps

1. Give a new dependency an exact version: no `^`, `~` or ranges. (PR #128)

# Checks

- The version in `package.json` is only digits and dots.

# Failure modes

- date-fns was added with a caret range and sent back (PR #128).

# Why it works

Exact versions keep every build the same.
