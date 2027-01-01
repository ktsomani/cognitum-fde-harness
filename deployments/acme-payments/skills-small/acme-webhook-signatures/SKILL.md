---
name: acme-webhook-signatures
title: "Acme: receive a webhook"
summary: "If this is a new inbound webhook endpoint, verify the provider's signature before doing anything else."
keywords: ["endpoint", "handler", "inbound webhook"]
---

**Scope:** HTTP handlers in the Acme Payments service.
**Owner:** Payments API team.

# When to fire

You are adding or changing an HTTP handler in the Acme Payments service that receives a provider's webhook.

# Steps

1. If this is a new inbound webhook endpoint, verify the provider's signature before doing anything else. (PR #134)

# Checks

- An unsigned webhook is refused.

# Failure modes

- An unverified dispute webhook let anyone post to it (PR #134).

# Why it works

Without the signature check, anyone can post to the endpoint.
