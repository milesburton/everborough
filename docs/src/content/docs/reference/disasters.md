---
title: Disasters and emergency services
description: What can go wrong, who responds, and how the city recovers.
---

## Disasters

| Disaster | What it does |
| --- | --- |
| Major fire | Sets a group of neighbouring buildings alight |
| Wildfire | Starts in the woods outside town, with the wind blowing towards the streets |
| Earthquake | A fault opens under the city. Buildings near it collapse or catch fire |
| Meteor strike | Seen eight days ahead. Flattens where it lands and starts fires around it |
| Tornado and flood | Weather that also wrecks buildings: see [Weather](../../reference/weather/) |

Start one from the **Disaster** menu, or let them happen. Above 800 people, one strikes about a year
after the last one ended, on average. Wildfires are the most likely in the dry season. Untick **Random** to stop that, along with accidental house fires. Lightning, tornadoes and
floods still come with the weather.

Only one disaster from the first four rows runs at a time.

## Earthquake

![A fault running through the city, with roads cut and buildings down](../../../assets/earthquake.webp)

Each one has a magnitude from 5.6 to 7.8 and a fault line up to 60 tiles long. Damage is worst beside the fault and grows
with the magnitude. In tests on four cities of 13,000 to 20,000 people, quakes of 6.0 to 7.8 cut 7 to 19 road tiles and cost 13 to 43
buildings. Where the fault runs matters as much as its size.

The crack opens outwards from the epicentre over five days, and it is real:

- **Buildings on it collapse.** Others nearby may fall or catch fire during the shock.
- **Roads it crosses are cut,** and so are bridges. Traffic and emergency crews go another way round, and a station that is
  cut off cannot help until its road is mended.
- **Army diggers mend roads** from whichever end they can reach, once the ground stops moving. Council workers do the same
  on their own, but take 160 days.

Weaker aftershocks follow the eight-day main shock for two months, and can bring down more buildings. The crack closes under
roads and plots as they are mended. In open country it fades over about 18 months.

Buildings sway, lights flicker and the view shakes. All of that is left out for anyone whose device asks for reduced motion.

## Wildfire

![A wildfire in the hills under an orange sky, with helicopters dropping water](../../../assets/wildfire.webp)

The woods are part of the simulation, in patches of three by three tiles.

- Fire spreads to nearby woodland, mostly downwind, and burns out as the fuel goes.
- The dry season, June to October, makes it spread faster. Rain and snow slow it.
- Roads and buildings stop it, but embers can set buildings within about four tiles alight.
- Helicopters drop water on the burning woods closest to buildings. Neighbouring boroughs always send two.
- Water bombers join in once three patches are alight: see below.
- Burnt trees stand charred for five months, then grow back from saplings over about two and a half years.

Fires vary a lot, from a dozen patches to more than a hundred. Smoke from a large one turns the sky orange.

### Water bombers

![A yellow and red flying boat dropping a sheet of water along a burning hillside](../../../assets/water-bomber.webp)

Two large flying boats come from outside the borough, and a third flies in if the city has an air base. Each one:

1. picks a straight stretch of river without bridges, handy for the fire
2. comes down and skims along it to fill its tank
3. climbs away and drops the load in a line across the freshest part of the fire
4. goes back for more until the fire is out.

They cannot turn on the spot, so a drop takes some lining up. In tests on three cities, with twelve fires each, they cut the woodland
lost by 12% to 21%. Single fires vary far more than that.

## Fire

A burning building grows hotter and more damaged each day. At 100% damage it collapses. Heat also spreads to
neighbours, and rain or snow slows it. If the fire goes out first, the building is saved and carries on.

## Who responds

The automatic mayor builds stations where most people are out of reach, taking over small or vacant plots. If you run the city, you place
them yourself, at any size.

| Service | Mayor considers the first at | Vehicles | Job |
| --- | --- | --- | --- |
| Fire station | 180 people | 3 fire engines | Put out fires |
| Police station | 600 | 2 police cars | Attend each scene, and crimes. Having police nearby raises land value |
| Hospital | 900 | 2 ambulances | Rescue people from rubble |
| Army base | 2,500 | 2 trucks, 4 diggers | Rescue people, mend roads and clear rubble |
| Air base | 4,000 | 2 helicopters, 2 jets | Helicopters drop water on fierce fires and wildfires. The jets have nothing to do yet |

- The nearest free vehicle goes, including one on its way back from another job.
- Ground vehicles drive the real road network, so a station across the river has further to go.
- Before the city has an air base, one helicopter can come from outside.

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
| Wildfire | Starts in the woods outside town, with the wind blowing towards the streets |
| Earthquake | A fault opens under the city. Buildings near it collapse or catch fire |
| Meteor strike | 39 | 355 |

The earthquake is left out because it has been reworked since. This is one city and one run of each, so treat it as a guide. Without services, new accidents can also keep the
count going.

## In the code

- `src/sim/disasters.ts`: what each disaster does, and how fire spreads between buildings
- `src/sim/forest.ts` and `src/sim/wildfire.ts`: the woods, and how they burn
- `src/sim/bomber.ts`: how the water bombers fly, fill up and choose a target
- `src/sim/fault.ts`: the crack, and what it breaks
- `src/sim/response.ts`: calls, dispatch, routes and vehicles
- `src/sim/growth.ts`: burning, clearing and rebuilding one plot
- `src/view/response.ts`: drawing it all
