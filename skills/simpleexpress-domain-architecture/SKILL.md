---
name: simpleexpress-domain-architecture
description: Use when scaffolding, adding, or organizing routes, middleware, plugins, or services in an Express 5 application built with simpleexpress, or when deciding how to structure a new Express 5 API. Covers the simpleexpress conventions for auto-loaded routes/, middleware/, and plugins/ folders and domain-first folder organization.
---

# `simpleexpress` Domain-Driven Architecture

Organize all Express 5 application code **vertically by business domain directly inside `routes/`** using `simpleexpress` directory entries (`<domain>/index.js`) and recursive `createApp(Router(), ...)` mounting. Mirror the semantic URL structure of the API in the folder hierarchy. Never create separate top-level `/controllers`, `/services`, or `/schemas` folders.

## Directory-to-Route Mapping & File Colocation

````text
src/
├── server.js                         # await createApp(import.meta.dirname) & app.listen()
├── plugins/                          # App-wide singletons attached to app.locals.plugins
├── middleware/                       # Global middleware (numbered for order: 10-auth.js)
└── routes/                           # Folder of domain folders (auto-scanned by simpleexpress)
    ├── users/                        # Mounts at /users
    │   ├── index.js                  # Exports { path: '/users', router } via createApp(Router(), import.meta.dirname)
    │   ├── users.service.js          # Safe: Colocated business logic (not scanned)
    │   ├── users.schema.js           # Safe: Validation schemas & types (not scanned)
    │   ├── users.test.js             # Safe: Colocated tests
    │   ├── middleware/               # Domain-scoped middleware (e.g., 10-require-user.js)
    │   └── routes/                   # Sub-routes mounted under /users (ONLY route modules live here)
    │       ├── list.js               # Exports { path: '/', router } -> GET /users
    │       └── profile/              # Nested sub-domain -> mounts at /users/:userId/profile
    │           ├── index.js          # Exports { path: '/:userId/profile', router }
    │           └── routes/
    │               └── avatar.js     # Exports { path: '/avatar', router } -> /users/:userId/profile/avatar
    └── shops/                        # Mounts at /shops
        ├── index.js                  # Exports { path: '/shops', router }
        └── routes/
            └── list.js               # Exports { path: '/', router } -> GET /shops

## Mounting a Domain

Each domain folder is self-mounting: its `index.js` recursively loads the folder's
conventions onto a fresh Router.

```js
// routes/users/index.js
import { Router } from 'express';
import { createApp } from 'simpleexpress';

const router = Router();
await createApp(router, import.meta.dirname);

export default { path: '/users', router };
````

The root scan sees `users/` as a directory entry and mounts it at `/users`; the
recursive `createApp` loads `users/routes/` and `users/middleware/`. Colocated files
(`users.service.js`, `users.schema.js`, `users.test.js`) are never scanned — only the
`routes/`, `middleware/`, and `plugins/` subfolders inside a domain are.

CommonJS twin: `module.exports = { path: '/users', router: createApp(router, __dirname) }`
— the loader awaits the promise. Always chain the final `listen` or outer mount onto the
promise the last `createApp` call returns.

## Route Parameters

A mount `path` is an Express **prefix**, not a route registration: `:params` inside it
are consumed at the mount boundary. A plain `Router()` sees `req.params = {}` for them —
even its own.

**Own params** — opt the module router in:

```js
// routes/users/profile/index.js — sees its own :userId
import { Router } from 'express';
import { createApp } from 'simpleexpress';

const router = Router({ mergeParams: true });
await createApp(router, import.meta.dirname);

export default { path: '/:userId/profile', router };
```

**Passing params down** — snapshot into `res.locals.params`, never top-level `res.locals`
keys: templates and rendering engines read top-level `res.locals`, and a raw `userId`
placed there could collide with (or shadow) a scrubbed value another router stored. One
namespaced key keeps the contract explicit:

```js
// routes/users/profile/middleware/10-snapshot.js
export default {
  before: true,
  middleware: (req, res, next) => {
    res.locals.params = { ...res.locals.params, ...req.params };
    next();
  },
};
```

Domain `before` middleware runs before the domain's routes and children mount, so each
level snapshots its own `req.params` and the chain accumulates. Deeper modules read
`res.locals.params.userId` — e.g. the `avatar.js` route module under
`/users/:userId/profile/avatar`. `req.params` itself only accumulates across levels when
_every_ router in the chain is created with `Router({ mergeParams: true })`. Distinct
param names avoid clobbering — siblings reusing `:id` should namespace
(`res.locals.params.pets = req.params`) or rename.

## Middleware

- Global middleware lives in the root `middleware/`; domain middleware in
  `<domain>/middleware/`.
- Number files to control order (`10-auth.js`, `20-audit.js`); entries sort by filename.
- Export `{ before, after, middleware }` with at least one flag `true`. `before` runs
  before routes, `after` after them.

## Plugins

- App-wide singletons live in the root `plugins/` folder, exposed as `app.locals.plugins`
  (type them with `createApp<Plugins>()`).
- Domain folders never load plugins; handlers reach them through `req.app.locals.plugins`.
  A stray `plugins/` folder inside a domain folder is ignored.

## Validation and Schemas

Colocate validation next to the route that uses it (`users.schema.js` beside
`routes/list.js`). Validate at the route boundary and throw explicit errors; keep schemas
free of Express imports so they stay unit-testable.

## Common Mistakes

- Creating top-level `controllers/`, `services/`, or `schemas/` folders — organize by
  domain inside `routes/` instead.
- Pointing a domain folder at itself or an ancestor; recursion never terminates.
- Exporting `handler` instead of `router`, or omitting `path` (1.x API / invalid module).
- Expecting a domain folder to load its own plugins.
- Expecting `:params` exported in `path` to appear in `req.params` — mount paths are
  prefixes; see Route Parameters (mergeParams opt-in or `res.locals.params` handoff).
- Dropping an intermediate promise in CommonJS composition.
