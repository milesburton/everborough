---
title: Disasters and emergency services
description: What can go wrong, who responds, and how the city recovers.
---

## Disasters

| Disaster | What it does |
| --- | --- |
| Major fire | Sets a group of neighbouring buildings alight |
| Earthquake | Shakes the city for nine days. Buildings collapse or catch fire, mostly near the centre of the quake |
| Meteor strike | Seen eight days ahead. Flattens where it lands and starts fires around it |
| Alien saucer | Drifts over the city and sets buildings alight with its beam |
| Tornado and flood | Weather that also wrecks buildings: see [Weather](/reference/weather/) |

Start one from the **Disaster** menu, or let them happen. Above 1,200 people, one strikes about every two years
on average. Untick **Random disasters** to stop that, along with accidental house fires. Lightning, tornadoes and
floods still come with the weather.

Only one disaster from the first four rows runs at a time.

## Fire

A burning building grows hotter and more damaged each day. At 100% damage it collapses. Heat also spreads to
neighbours, and rain or snow slows it. If the fire goes out first, the building is saved and carries on.

## Who responds

The automatic mayor builds stations where most people are out of reach, taking over small or vacant plots. If you run the city, you place
them yourself, at any size.

| Service | Mayor considers the first at | Vehicles | Job |
| --- | --- | --- | --- |
| Fire station | 180 people | 3 fire engines | Put out fires |
| Police station | 600 | 2 police cars | Attend each scene. Having police nearby raises land value |
| Hospital | 900 | 2 ambulances | Rescue people from rubble |
| Army base | 2,500 | 2 trucks, 4 diggers | Rescue people, then clear rubble |
| Air base | 4,000 | 2 helicopters, 2 jets | Drop water on fierce fires, and fight the saucer |

- The nearest free vehicle goes, including one on its way back from another job.
- Ground vehicles drive the real road network, so a station across the river has further to go.
- Before the city has an air base, one helicopter and two jets can come from outside.

## Rebuilding

1. Ambulances and army trucks reach everyone trapped.
2. Diggers clear the rubble. Without them it takes 160 days.
3. The building is rebuilt at the size it was.

The panel counts people **rescued** and buildings **rebuilt**. Nobody dies: anyone not reached gets out by the time
the plot is cleared, and is counted as rescued.

## How much services matter

One test city of about 19,000 people was hit by each disaster twice, with and without its services. The table shows days
until nothing was burning or wrecked. The test stopped counting after 400 days.

| Disaster | With services | Without |
| --- | --- | --- |
| Major fire | 21 | 355 |
| Earthquake | 72 | 355 |
| Meteor strike | 39 | 355 |
| Alien saucer | 78 | 141 |

This is one city and one run of each, so treat it as a guide. Without services, new accidents can also keep the
count going.

## In the code

- `src/sim/disasters.ts`: what each disaster does, and how fire spreads
- `src/sim/response.ts`: calls, dispatch, routes and vehicles
- `src/sim/growth.ts`: burning, clearing and rebuilding one plot
- `src/view/response.ts`: drawing it all
