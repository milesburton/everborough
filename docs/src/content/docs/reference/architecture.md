---
title: Architecture
description: How the simulation, view and interface fit together.
---

```text
seed ──> world (terrain, street plan)
              │
commands ──> tick(state, world, commands) ──> next state
   ▲                                             │
   ├── automatic mayor                           ├──> 3D view
   └── player tools                              └──> HUD and save
```

| Folder | Job |
| --- | --- |
| `src/sim/` | The city itself. Pure functions over plain data |
| `src/view/` | Draws a state with Three.js. Never changes it |
| `src/ui/` | The panels and buttons |
| `src/main.ts` | The clock: runs ticks, draws frames and saves |
| `tools/` | Prepares the art |

## State

`CityState` is plain JSON: the seed, day, funds, roads, lots, weather, disaster,
emergency vehicles and recent news. The terrain and street
plan are worked out from the seed, so they are not saved. A save is the state as text, plus
what you were looking at: see [Saves](../../reference/saves/).

## Needs and reasons

`src/sim/needs.ts` surveys the districts and turns needs and reasons into words. The mayor, the city report and the hover
card all use it, so they always agree. `src/ui/describe.ts` builds the hover card.

## Overlays

`src/ui/layers.ts` turns a state into a colour for each plot, a legend and a one-line summary. It uses the same rules as the
hover card and the city report. `src/view/plan.ts` writes the colours into a small texture, one pixel for each tile, and the shared
material reads it by position. No models are rebuilt, so switching overlays is instant.

Some overlays compare every building with every other. They are worked out again at most every 0.7 seconds, and less often when
they are slow.

The colours avoid red against green and were checked for common kinds of colour blindness.

## Curved streets

The simulation only knows square tiles. `src/view/bend.ts` curves them as they are drawn: it adds one smooth function to the shader
steps that every Three.js material shares, so roads, buildings, water and effects all move together. Routes, saves and rules are the
same as on a straight map.

- The curve comes from the seed. A page shows one city, so there is one curve for each page.
- The same function exists in TypeScript, with its inverse. The camera and the mouse use it to find the right tile.
- Tests check that the land never folds over, that buildings are not squashed, and that every tile can be found again.
- Give view code positions on the square map, as usual. A custom shader must include `common` and call `bend()` itself, unless it
  follows the camera, as rain does.

## Diagonal roads

A road is a list of tiles, and tiles join along their sides. A diagonal joins two tiles that only touch at a corner, so it is stored
as a link of its own in `diagonals`. Cities without any leave the field out and play exactly as they did before.

- `src/sim/network.ts` says which tiles lead to which. Routes, repairs, traffic and drawing all use it.
- Where a diagonal crosses a street it also brushes the next tile along. That side is left closed, so each crossing is one junction.
- `src/view/diagonals.ts` makes the slanted road and bridge pieces by bending the straight models.
- `src/view/stance.ts` turns the buildings on plots whose corner a diagonal clips.

## Building tools

`src/sim/tools.ts` turns a drag into a proposal: a command, the cells to highlight, the cost and any problem. It is pure,
so it is tested without a browser. `src/ui/builder.ts` handles the pointer and undo, and `src/view/overlay.ts` draws the
preview.

## Randomness

`hash(seed, day, id, purpose)` gives a repeatable number between 0 and 1. No random generator is stored, so
a reloaded city carries on exactly as it would have.

Traffic uses ordinary randomness, because it is decoration and does not affect the city.

## Drawing

- Each model is one instanced mesh. A city of 17,000 people takes about 180 draw calls.
- Weather and time of day are shared shader values, so snow, wet roads, cloud shadow and lit windows change
  everywhere at once.
- Windows are found by their colour in the texture, which avoids editing any models.
- If frames stay slow for a few seconds, the view lowers its resolution, then turns shadows off.

On a laptop with Radeon 780M graphics, a city of 18,000 people held 60 frames a second at 1280 by
800. It has not been measured on a phone.
