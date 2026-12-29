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

## Going public

1. Choose a final name and a licence for the code.
2. Make the repository public.
3. Add a Pages deployment to the workflow.
4. Publish the docs beside the app, and link them from its footer.
