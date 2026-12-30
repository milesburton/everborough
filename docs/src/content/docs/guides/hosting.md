---
title: Hosting
description: How the game and its docs are published, and how to host a copy.
---

The game is a static site with no server.

| What | Where |
| --- | --- |
| Game | https://milesburton.com/everborough/ |
| Docs | https://milesburton.com/everborough/docs/ |
| Source | https://github.com/milesburton/everborough |

## Publishing

Every push to `main` runs the checks, then publishes the game and these docs together on GitHub Pages. Nothing is published if a
check fails. `npm run site` builds the same thing locally in `dist/`, and checks that every link between pages works.

`npm run build` builds the game alone. It uses relative paths, so it works from any folder on any web server.

## On your own server

`npm run deploy` builds the app, copies it to a server and restarts it as a systemd service:

```sh
EVERBOROUGH_HOST=user@host npm run deploy
```

The server needs Node 22.18 or later, and the user needs `sudo`. The service listens on `127.0.0.1:8791`, so put a reverse
proxy with HTTPS in front of it. `/health` answers `ok` for monitoring. The files are in `deploy/`.

Each web address has its own saves, so cities from a local preview do not appear on the server.
