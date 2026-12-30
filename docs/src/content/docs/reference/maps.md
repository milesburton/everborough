---
title: Maps
description: How each city gets its own land and streets.
---

![Four cities: on a coast, at a river mouth, by a lake, and where a river forks](../../../assets/maps.webp)

Every new city has its own land and street plan. Both come from its seed, so the same seed always gives the same map.

## Land

| Kind | What to expect | Share of maps |
| --- | --- | --- |
| River | One river, running in any direction | 3 in 10 |
| Lake | A river that widens into a lake | 2 in 10 |
| Fork | A river that splits in two | 2 in 10 |
| River mouth | A river that meets the sea, with land on both sides | 2 in 10 |
| Coast | Sea along one side, and no river | 1 in 10 |

Hills ring the map, further back on one side than the other. Some maps also have up to three hills inside the ring, which streets
go round. Every map has a dry centre and enough flat land for a full game.

## Streets

| Layout | What it looks like | Share of maps |
| --- | --- | --- |
| Old | Short, uneven streets in the middle, with planned ones further out | 1 in 4 |
| Boroughs | Each neighbourhood has its own pattern and direction | 2 in 4 |
| Grid | One regular grid for the whole city | 1 in 4 |

Streets follow shores and hills in steps, as everything sits on square tiles. This is the automatic mayor's plan. When you build the
city yourself, draw the roads wherever you like.

On these maps, the mayor builds beyond a new bridge before paying for the next one.

## The test map

Tick **Use the test map** in **New city** to get the same land, streets and starting conditions every time. It is off by default, and useful
for comparing notes with someone else or trying a change. It is seed 42. Starting it again replaces your last city there.

The city plays out the same way too, until you change something.

## Older cities

Cities started before varied maps keep the land they were built on. Their seeds are below 1,000,000, and those seeds still use the
first map generator. Varied maps have seeds from 1,000,000 up.

## In the code

- `src/sim/landscape.ts`: water, shores and hills. It tries again until a map is fit to build on.
- `src/sim/streetplan.ts`: street layouts, plots and bridges
- `src/sim/terrain.ts` and `src/sim/plan.ts`: choose between the first maps and varied ones

Changing how a seed becomes a map would put saved cities on the wrong land. To change the generator, give the new version its own
range of seeds. A test guards the first maps.
