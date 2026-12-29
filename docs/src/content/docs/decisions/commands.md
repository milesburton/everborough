---
title: "Decision: commands drive the city"
description: Why the automatic mayor uses the same commands a player will.
---

**Status:** accepted, 29 December 2026

## Context

This starts as a city to watch, but should be able to become a game. If the growth code changed the city
directly, player tools would need a second set of rules later.

## Decision

- The city is immutable data. `tick` returns a new state.
- Roads, zoning, stations, demolition, weather and disasters happen only through a `Command`.
- The automatic mayor reads the state and returns commands. It has no special powers.
- A command that is not allowed leaves the city unchanged.

## Consequences

- The player tools added later needed an interface and a few new commands, but no second set of rules.
- A player and the mayor can work on the same city.
- Copying the plots each day costs a little time: about 0.1 ms a day on the development laptop.
- `attempt` returns the new city and its cost, or the reason for refusing. The building preview uses it, so the preview
  and the result cannot disagree.
