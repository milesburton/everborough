---
title: Power, water and refuse
description: What a city needs to keep the lights on, and what happens when it runs short.
---

![Half the city centre dark during a power cut](../../../assets/blackout.webp)

Homes, shops and industry all need power, water and bin collections. There are no pipes or cables to lay: a plant anywhere in the
city supplies all of it. What matters is having enough, and keeping some of it close by.

## Plants

| Plant | Supplies | Cost | Opens at | Worth knowing |
| --- | --- | --- | --- | --- |
| Refuse centre | 10,000 people | £1,000 | 400 people | Homes more than 28 tiles from one lose land value |
| Water works | 14,000 people | £1,500 | 600 | More than 9 tiles from open water it uses boreholes, and supplies 40% less |
| Power station | 16 MW | £2,500 | 800 | Lowers the value of homes nearby until it is made clean |
| Substation | None: it protects an area | £400 | 800 | Districts within 24 tiles of one are cut off later |
| Wind and solar farm | Up to 6 MW | £1,500 | 1,500 | Clean, but weak in winter and under cloud |

A resident uses 1 kW, a shop or office job 1.2 kW and an industrial job 2 kW. Clean buildings use a quarter less. Shops and industry
also use some water and fill some bins.

## The region helps small towns

Every town gets the first 2.5 MW, water for 2,000 people and bins for 1,200 from the region, at a fair price. Beyond that a city
can buy in up to a fifth of what it needs, at about twice the usual price. Anything more has to come from its own plants.

**Report** shows how much is used and available. The panel at the top left says **Enough**, **Buying in** or what is short.

## When there is not enough

| Short of | What happens |
| --- | --- |
| Power | Whole districts are switched off in turn, changing every four days. Windows and street lamps go dark, most tax from there is lost, and land value falls |
| Water | Fire engines have less water to use |
| Refuse | Streets run down quickly |

All three slow growth and add to [neglect](../../reference/streets/). When power is cut, districts far from a substation go first and those
with a hospital go last. Emergency services and plants have their own generators and never go dark.

A long, deep shortage can bring down the [whole grid](../../reference/extremes/).

## Money

Residents and businesses pay bills, which more than cover the cost of supplying them from a well-used plant. Every plant also has staff to pay, so building far
too many loses money, and so does buying in. **Finances** shows the bills, the plants and what was bought in.

## The automatic mayor

The mayor plans for 8% more than the city needs, and puts this ahead of everything else. It borrows if the city is having to
buy in. Water works go by the river, power stations and refuse centres away from homes. Once people ask for
[cleaner air](../../reference/story/), it adds wind and solar farms when there is £12,000 to spare, and existing power stations
are made clean.

The plan is for ordinary weather. [Extreme weather](../../reference/extremes/) can still leave the city short.

## Cities saved before this existed

The region supplies everything these cities lack for two years, at a price, while plants are built. The automatic mayor does that by
itself. If you run the city, start with power, because after two years the cuts begin.

## In the code

- `src/sim/utilities.ts`: supply, need and prices
- `src/sim/grid.ts`: power cuts
- `src/sim/mayor.ts`: planning new plants
- `src/view/catalog.ts`: what each plant looks like
