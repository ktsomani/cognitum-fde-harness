---
name: acme-feature-flag-names
title: "Acme: add a feature flag"
summary: "Name the flag `ff_<team>_<feature>` in lower snake case."
keywords: ["feature flag", "flag", "rollout", "gate"]
---

**Scope:** The flags map and `package.json` in the Acme Payments service.
**Owner:** Developer experience team.

# When to fire

You are putting something behind a new feature flag in the Acme Payments service.

# Steps

1. Name the flag `ff_<team>_<feature>` in lower snake case. (PR #155)

# Checks

- The flag name starts with `ff_` and the owning team.

# Failure modes

- `smartRouting` was rejected because nobody could tell who owned it (PR #155).

# Why it works

A named owner can clean up an old flag.
