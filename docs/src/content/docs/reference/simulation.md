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

## Local needs

The map is divided into named districts. The names depend on the seed. In each one, the game works out:

| Need | Counts people who are |
| --- | --- |
| Work | without a job within 30 tiles of the district's centre |
| Shops | short of shops within 18 tiles |
| Fire | more than 20 tiles from a fire station, once the city has 180 people |
| Police | more than 24 tiles from a police station, once it has 600 |
| Hospital | more than 26 tiles from a hospital, once it has 900 |

Homes and shops without that help lose land value and stop growing, so a neglected area stays poor. Good cover raises it a
little.

## The automatic mayor

Every 12 days the mayor makes at most one decision, in this order:

1. **Emergency cover.** If a service is missing or enough people are out of reach, it builds a station where that helps
   most people. If it cannot afford one, it saves up.
2. **An army or air base,** once the city is large enough and has money to spare.
3. **A bridge,** as the city grows.
4. **A new block,** for whatever the whole city is shortest of, placed near the district that needs it most.
5. **Redevelopment,** when no land is left. Every 60 days, up to three small homes near a district badly short of work or
   shops make way for shops and offices.

Each decision is announced with its reason and place, and every plot remembers why it was chosen.

## Buildings

A plot goes from vacant to under construction to active. After 120 days it may be upgraded if there is
demand and its land value is high enough.

| Zone | Level 1 | Level 2 | Level 3 | Level 4 |
| --- | --- | --- | --- | --- |
| Homes (residents) | 5 | 12 | 70 | 260 |
| Shops and offices (jobs) | 10 | 34 | 110 | 420 |
| Industry (jobs) | 16 | 38 | 80 | |

Land value rises near the centre, the river and parks, and as the city grows. Nearby industry and missing emergency
cover lower it.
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
