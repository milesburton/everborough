---
title: Life on the streets
description: What happens when a city cannot pay for its services.
---

![Tents in a park, with bin bags, cardboard and skips along the kerb](../../../assets/streets.webp)

A big city needs street services: cleaning, shelter places and neighbourhood policing. You set the budget in **Finances**, from
0% to 150% of the usual. Cuts save money straight away, and the harm takes months to show.

## Neglect

The game keeps one figure for how far services have fallen behind. It rises with:

- cuts to street services
- bills the city cannot pay
- people out of work
- a slump in the economy.

It climbs faster than it falls, so a year of cuts takes more than a year to repair. Towns under 600 people are not affected, and
the effect grows until 14,000.

The panel describes it in five steps: **Clean and safe**, **A little untidy**, **Run down**, **Struggling** and **In crisis**.

## What it does

| Sign | Effect |
| --- | --- |
| Rubbish | Collects along the kerbs, worst in the most run-down districts |
| Homelessness | Tents go up in parks, on vacant plots and along pavements. At worst, nearly 2% of people sleep rough |
| Crime | Police cars attend incidents. Accidental fires become up to four times as likely |
| Shut shops | Shops close in the worst areas, taking their jobs and taxes with them, and reopen once things improve |
| Slower growth | Demand falls, and run-down areas are less likely to get bigger buildings |

Districts differ, and places out of reach of a police station fare worse. Point at a building to see how its streets are doing. The
**Report** panel has the totals.

## Getting out of it

1. Raise street services to 100% or more. Above 100% speeds up recovery.
2. Bring in work, so fewer people are out of a job.
3. Build police stations where there are none.
4. If money is short, raise taxes or borrow. Leaving it costs more, as shut shops pay no tax.

In six test cities run by the automatic mayor, streets were run down or worse for 14% to 48% of the time once there were 3,000 people.
None reached **In crisis**.

Cuts are harder to undo if the money is not there. Two test cities had no street services for six years, then 125%. With taxes
raised to 13%, both were clean again within three years. With taxes left alone, one ran out of money and was still run down
seven years later.

## In the code

- `src/sim/streets.ts`: neglect, homelessness, crime and shut shops
- `src/sim/finance.ts`: the economy and the budget
- `src/view/streets.ts`: tents and rubbish
