---
title: Saves
description: What is saved in the browser, and when.
---

The city is saved in the browser's local storage every ten seconds, and when you leave or switch away from the page.
The footer shows the time of the last save.

A save holds everything needed to carry on: the whole city, including any disaster and the crews on their way, plus
the time of day, speed and camera position. The city does not grow while the page is closed.

## Several cities

The five most recent cities are kept. Switch between them from the menu beside **New city**. Starting a sixth asks
first, then drops the one you have not opened for longest.

## Limits

- Saves belong to one browser on one device. Private windows forget them.
- Clearing site data deletes them.
- If storage is full or blocked, the footer says so and the city carries on unsaved.
- The same site at a different address, or on a different port, has separate saves.

## In the code

`src/storage.ts` stores each city under `city-v2:<seed>`, with a list under `cities-v2`. `src/sim/save.ts` checks a
save and upgrades older versions. When `CityState` changes shape, raise `version` and extend `upgrade`, so existing
cities keep working.

Cities saved before [power, water and refuse](../../reference/utilities/) existed get two years of help from the region.
