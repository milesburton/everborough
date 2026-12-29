---
title: Hosting
description: Where the app can run, and why it is not public yet.
---

`npm run build` writes a static site to `dist/`. It uses relative paths, so it works from any folder on any
web server.

**The project is private for now.** Continuous integration builds it but does not publish it. A GitHub
Pages site can be public even when its repository is private, so Pages stays off until the project is ready.

To look at a build on another device on your network:

```sh
npm run build
npx vite preview --host
```

## On your own server

`npm run deploy` builds the app, copies it to a server and restarts it as a systemd service:

```sh
EVERBOROUGH_HOST=user@host npm run deploy
```

The server needs Node 22.18 or later, and the user needs `sudo`. The service listens on `127.0.0.1:8791`, so put a reverse
proxy with HTTPS in front of it. `/health` answers `ok` for monitoring. The files are in `deploy/`.

Each web address has its own saves, so cities from a local preview do not appear on the server.

## Going public

1. Choose a final name and a licence for the code.
2. Make the repository public.
3. Add a Pages deployment to the workflow.
4. Publish the docs beside the app, and link them from its footer.
