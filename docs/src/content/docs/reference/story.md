---
title: The story
description: Seven eras, from a riverside village to an empty valley, and back again.
---

Left to itself, a city goes through its whole story in about three hours at normal speed. There is no deadline and no game over.
The panel shows the current era and what comes next.

| Era | What happens | Moves on when |
| --- | --- | --- |
| Village | Cottages and corner shops | 1,000 people live here |
| Town | Flats, offices and factories | 8,000 people |
| City | Towers, and the map fills up | 12,000 people, and the city has had time to settle |
| Clean city | Old industry is rebuilt with solar panels. Wind turbines go up in the hills | 90% of industry is clean, and enough time has passed |
| Looking up | A launch site is built on the edge of town | It is finished |
| Departure | A rocket leaves every ten days. Mostly, the edge of town empties first | Nobody is left |
| Wilderness | Streets break up, buildings sink into the ground and trees take over | New settlers arrive |

Small, silly news items turn up along the way. None of them matter.

![A rocket leaving the edge of the city](../../../assets/launch.webp)

![The city years later, sinking into woodland](../../../assets/wilderness.webp)

## If you run the city

- **You decide when people leave.** The launch site opens in the building tools during Looking up, and costs £20,000. Until you
  build it, the city carries on.
- Once people start leaving, nothing new can be built.
- When the last trace of the town has gone, **Invite new settlers** appears. They bring a town centre and £12,000. The valley waits
  for as long as you like.

The automatic mayor builds the launch site itself, and new settlers arrive about a year after the valley is empty.

## Starting again

New settlers find the same valley, with trees where the last town stood. Goals start again. The counts of people rescued and
buildings rebuilt carry on.

## Older saves

A city saved before the story existed joins it as a village, town or city, depending on its size.

## In the code

- `src/sim/eras.ts`: when eras change, who leaves, and how things decay
- `src/sim/chatter.ts`: the silly news
- `turnPage` and `resettle` in `src/sim/city.ts`: moving on, and starting again
