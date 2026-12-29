---
title: "Decision: static, with no backend"
description: Why the city runs entirely in the browser.
---

**Status:** accepted, 29 December 2026

## Context

The project should be cheap to host and easy to publish on GitHub Pages. A server was allowed if needed.

## Decision

Run everything in the browser and save to local storage. Use no server.

## Consequences

- Any static host works, and nothing needs patching or backing up.
- The city stops when the page is closed. It does not grow while you are away.
- A save belongs to one browser on one device.
- Shared cities or accounts would need a server, and a new decision.
