---
title: Simulation rules
description: How the city decides what to build.
---

One tick is one day. A month has 30 days and a year has 360. These rules are tuned for pace and looks, not
realism.

## Land

The map is 120 by 120 tiles, with hills round the edge and a river across it. Streets follow an irregular
grid planned from the seed. The city opens the plan block by block, so it spreads outwards.

## Demand

- About half the residents want jobs.
- Homes are wanted when there are more jobs than workers.
- Shops and industry are wanted when there are more residents than they can serve.

## The automatic mayor

Every 12 days the mayor looks for the zone in shortest supply. If fewer than three plots of that kind are
free, it opens the best affordable block:

- homes and shops near the centre
- industry on one side of town, chosen by the seed
- parks and corner shops mixed in

Bridges come first at 350 people, then one more for about every 1,500.

## Buildings

A plot goes from vacant to under construction to active. After 120 days it may be upgraded if there is
demand and its land value is high enough.

| Zone | Level 1 | Level 2 | Level 3 | Level 4 |
| --- | --- | --- | --- | --- |
| Homes (residents) | 5 | 12 | 70 | 260 |
| Shops and offices (jobs) | 10 | 34 | 110 | 420 |
| Industry (jobs) | 16 | 38 | 80 | |

Land value rises near the centre, the river and parks, and as the city grows. Nearby industry lowers it.
After 900 days a building may be replaced by another of the same size, so an old city keeps changing.

## Services

The mayor builds a fire station, police station, hospital, army base and air base as the population grows: see
[Disasters and emergency services](/reference/disasters/).

## Roads

A plot needs a road in front of it to be built on or upgraded. If its road is demolished, what is already there stays.

## Money

| Each day | Amount |
| --- | --- |
| Base income | +£8 |
| Tax from each resident or job | +£0.02 |
| Everyday services for each resident | −£0.014 |
| Each station | −£3 |
| Each park | −£0.40 |
| Each road tile | −£0.03 |

Money is tight for a small town and stops limiting a large one. The city can go into debt through upkeep, but nothing
can be built without the cash for it.
