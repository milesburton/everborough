---
title: Adding art
description: How models get from the art packs into the app.
---

The original packs hold hundreds of models. `tools/pack-assets.ts` takes the ones listed in
`tools/packs.ts`, bakes in their transforms, centres them and writes one compressed file per pack to
`public/models/`. The 100 Kenney
models in those files, with the fourteen below, come to about 2 MB.

## Add a model

1. Download the pack from the address in `tools/packs.ts` and compare its SHA-256 with the one there.
2. Extract it into a folder named after the zip, with spaces changed to hyphens and brackets removed.
3. Add the model's name to the pack in `tools/packs.ts`.
4. Run `npm run assets -- <folder holding the extracted packs>`.
5. Use it in `src/view/catalog.ts`, which decides what stands on each kind of plot.

A test fails if the catalogue uses a model that is not shipped, so nothing can appear as a placeholder.

## Vehicles from other artists

`tools/pack-response.ts` builds `response.glb`: the rocket and launch site, solar panels and wind turbines,
the saucer, helicopter, jet and army vehicles. Their textures are baked
into vertex colours, so they share one material. It also repaints the army vehicles olive, and removes the red cross
markings from the jet because that emblem is protected by law.

The helicopter and jet were converted to GLB with Blender 5.3.1 and are kept in `tools/source/`. The water bomber comes from an airliner:
`tools/water-bomber.py` removes its wheels, adds a hull and floats and repaints it. To rebuild the pack, run
`npm run assets:response -- <folder holding the extracted Kenney packs>`.

## Rules

- CC0 art only, unless the licence is recorded in [Credits and licences](../../reference/credits/) and allows
  redistribution.
- Do not use names, logos or models from other city-building games.
- One tile is one unit. Plots are two by two, and models face +z, towards the road.

## Colour schemes

Three packs come with alternative textures. Each building picks one, and all schemes for a model are drawn
in a single draw call.
