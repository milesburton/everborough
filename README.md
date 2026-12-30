# Everborough

**Play:** https://milesburton.com/everborough/ · **Docs:** https://milesburton.com/everborough/docs/

![The city at dusk, with towers beside the river](docs/src/assets/preview.webp)

Build a 3D city from a small town centre, or leave an automatic mayor to it and watch. Over about three hours a riverside village
becomes a city, cleans up its act, builds a rocket and leaves. Then nature takes the valley back, until somebody new turns up.

- Every city is generated from a seed, so each map and its history can be repeated
- Roads, zoning, emergency services, taxes, loans and goals
- Seasons and weather, wildfires, and earthquakes that tear up the streets
- Districts with their own needs, and a reason for every building
- No account, no server and no tracking. Cities are saved in your browser

"Everborough" is a working title.

## Running it

You need Node 24 or later.

```sh
npm install
npm run dev
```

| Command            | What it does                                       |
| ------------------ | -------------------------------------------------- |
| `npm run check`    | Lint, type-check and unit tests                    |
| `npm run test:e2e` | Plays the built game in a real browser             |
| `npm run site`     | Builds the game and its docs, and checks the links |

## Docs

The [docs](https://milesburton.com/everborough/docs/) cover how to play, how the simulation works, the design decisions and where
the art comes from. Their source is the Starlight site in `docs/`.

## Licence

The code is under the [MIT licence](LICENSE). The art is by [Kenney](https://kenney.nl) and others, and is released under CC0. See
[credits](https://milesburton.com/everborough/docs/reference/credits/).
