---
title: Weather
description: What each kind of weather does, and when it comes.
---

| Weather | When | Effect on the city |
| --- | --- | --- |
| Clear, cloudy | All year | None |
| Fog | Mostly autumn and winter | Traffic slows |
| Rain | All year | None |
| Thunderstorm | Mostly summer | Lightning can set a building on fire. Substations can be knocked out |
| Snow | December to February | Settles, then melts. Traffic slows |
| Tornado | Rare, mostly summer | Crosses the map and wrecks what it touches |
| Flood | Rare, mostly February to May | The river spreads and can wreck buildings near it. Riverside plants stop working |
| Deep freeze | December to February | Heating strains the power grid, and pipes burst |
| Heatwave | June to August | Cooling strains the power grid, and woods dry out |
| Drought | May to August | The river falls, and water runs short |

The last three can bring down the whole power grid: see [Extreme weather and the grid](../../reference/extremes/).
See [Disasters and emergency services](../../reference/disasters/) for how the city recovers.

Each kind lasts 40 to 100 days, except a tornado at 75, a deep freeze at 50 to 90 and a drought at 100 to 180. Real weather would flash past at this speed, so the
weather runs on its own scale.

The panel shows the temperature, which follows the season and the weather.

Lightning lights up the sky. That flash is left out for anyone whose device asks for reduced motion.

The odds are in `weatherOdds` in `src/sim/weather.ts`.
