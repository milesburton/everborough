---
title: Extreme weather and the grid
description: Deep freezes, heatwaves and droughts, how the power grid can collapse, and how to stop it.
---

![A frozen river and snowy streets, with half the city's power cut](../../../assets/freeze.webp)

Three kinds of weather test the city's [power and water](../../reference/utilities/). Each has a season, and a severity that is
different every time. They take about 12 days to set in.

| Weather | When | At its worst |
| --- | --- | --- |
| Deep freeze | December to February | −22°C. Power use up 60%, water use up 40% from burst pipes, and unprotected power stations down 30% |
| Heatwave | June to August | 40°C. Power use up 40% for cooling, water use up 35%, power stations down 10%. Wildfires are more likely |
| Drought | May to August | The river falls. Riverside water works down 55%, power stations down 20% for lack of cooling water. Wildfires are more likely, and burn faster |

In a freeze or a heatwave the neighbours need their power too, so there is much less to buy in, and in a freeze it costs up to four times as much.
Boreholes hardly notice a drought. When the river is very low, only one water bomber at a time can fill up.

![A drought: a shrunken river, bare banks and brown grass](../../../assets/drought.webp)

## Plants that stop working

Weather can put a plant or substation out of action for 6 to 15 days.

| Cause | What it hits |
| --- | --- |
| Deep freeze | Power stations, solar farms, water works and, less often, substations |
| Heatwave | Substations and power stations |
| Thunderstorm | Substations, solar farms and, rarely, power stations |
| Flood | Any of them close to the river, until the water has gone down |

When a substation fails, its whole district loses power until it is mended.

## How the grid collapses

1. **Shortage.** Districts are [switched off in turn](../../reference/utilities/#when-there-is-not-enough). This can go on for as long as it has to.
2. **Strain.** When more than 12% of the power needed is missing, turning districts off is not enough, and strain builds up. The bigger the
   shortage, the faster it builds.
3. **Collapse.** At 100% the whole grid goes down, hospital districts included. Emergency services still have their generators.
4. **Restart.** Engineers need 8 days before the first district comes back, then 2 days for each one after it. Hospitals come first, then
   power stations.

**Report** shows the strain, and a warning appears at 50%. One test city of 25,000 people, with nobody in charge and nothing protected, lost its grid about five weeks into the
worst possible freeze, and needed about 50 more to get everyone back.

## Homes without heating

In a deep freeze a home goes cold if its power is off. Up to 9% of other homes have a boiler that fails. Cold homes wear the city down, and
people who light candles and stoves in the dark are five times as likely to have a fire. Nobody dies.

## What you can do

Both of these are under **Report**.

- **Weatherproof your plants,** before you need to. It costs £350 each. In a freeze, a protected power station loses 5% instead of 30%, and
  plants are far less likely to fail.
- **Save power and water,** once you do. This works straight away.

| Setting | Effect | Cost |
| --- | --- | --- |
| Ask people to save | Everyone uses 10% less | Slightly less tax |
| Close industry and offices | Workplaces use 75% less, and homes 10% less | Most of the tax from jobs, and streets slowly suffer |

Building another power station helps too, if there is time.

## The automatic mayor

The mayor reviews rationing every 12 days, so a sudden freeze can still cause power cuts. It only thinks of weatherproofing after the city has been through its first
deep freeze, and once there is money to spare.

In eight test games from start to finish there were 46 deep freezes, 41 heatwaves and 27 droughts. The mayor never lost the grid. The worst strain was 37%, and power was
short on 0.6% to 1.9% of days.

## Trying it out

Pick **Deep freeze**, **Heatwave** or **Drought** from the **Disaster** menu, in any season. Weather started by hand is always severe.

## In the code

- `src/sim/weather.ts`: when extremes come, how severe they are, and the temperature
- `src/sim/grid.ts`: failures, strain, collapse, restart and rationing
- `src/sim/utilities.ts`: what weather does to supply and need
