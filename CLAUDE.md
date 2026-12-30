# Everborough

Evolving 3D city. Vite, TypeScript and Three.js, no server. Docs (Starlight) in `docs/`. The name is a working
title: the app reads it from `src/config.ts`.

- `npm run check` before every commit; conventional commits.
- `src/sim/` is pure: no Three.js, DOM, `Math.random` or mutation. Randomness is `hash(seed, day, id, salt)`
  with a salt not used elsewhere.
- Everything that changes the city is a `Command`. The automatic mayor gets no special powers.
- `src/view/` only reads state. Look at screenshots after changing it.
- CC0 art only, real models only. Record every source in `docs/.../reference/credits.md`.
- Explanations go in `docs/`; code comments stay short.
- Public repo (MIT). Every push to `main` publishes the game and docs to GitHub Pages at milesburton.com/everborough/. Keep
  private infrastructure (hosts, addresses, internal names) out of this repo.
- Links in the docs are relative, because the site lives in a subfolder. `npm run site` checks them.
