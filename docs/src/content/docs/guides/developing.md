---
title: Developing
description: Running, testing and inspecting the project.
---

You need Node 24 or later.

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run check` | Lint, type-check and unit tests. Run it before every commit |
| `npm run coverage` | Unit tests with coverage limits |
| `npm run test:e2e` | Loads the built app in a real browser |
| `npm run build` | Production build in `dist/` |
| `npm run assets -- <folder>` | Repacks the art: see [Adding art](../../guides/art/) |

The docs are a separate project in `docs/`. Run `npm install` and `npm run dev` there.

## Debug tools

Add `?debug` to the address to get a `city` object in the browser console:

```js
city.state                                       // the current city
city.skip(360)                                   // move on a year
city.setHour(21)                                 // night
city.send({ type: 'setWeather', kind: 'tornado' })
city.send({ type: 'startDisaster', kind: 'meteor' })
```

## Conventions

- Conventional commits, checked by a commit hook.
- `src/sim/` stays pure: no Three.js, no DOM, no `Math.random` and no changes to its inputs. The tests
  freeze a city to enforce the last one.
- To rename the project, change `APP_NAME` in `src/config.ts`, then the README, `package.json` and docs.

## Browser tests in software

Without a graphics card the browser test draws in software and is slow. It checks that the city loads, runs
and saves. It does not judge how it looks, so take screenshots when you change the view.
