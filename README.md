# simpleExpress

simpleExpress loads an Express 5 app from a few convention folders. Put routers in
`routes/`, middleware in `middleware/`, and shared helpers in `plugins/`, and it wires them
together. You get a plain Express app back and decide how to listen.

Written in TypeScript for ESM and CommonJS, with declarations for both. Requires Node.js
20 or newer; `express` 5 is included as a dependency.

## Quick start

```sh
npm install simpleexpress
```

Using an AI coding agent? Run `npx simpleexpress-skill` once so it scaffolds
routes, middleware, and plugins the simpleexpress way (see
[Agent Skill](#agent-skill)).

```js
import { createApp } from 'simpleexpress';

const app = await createApp(import.meta.dirname);

app.listen(3000, () => {
  console.log('Listening on http://localhost:3000');
});
```

For CommonJS, use `const { createApp } = require('simpleexpress')` and pass `__dirname`.

Your project only needs convention folders:

```text
my-app/
  server.js
  routes/        # required to serve routes
  middleware/    # optional
  plugins/       # optional
```

Missing folders simply load nothing.

## Conventions

Convention folders are scanned at the top level and sorted by filename, so loading and
mounting happen in the same order on every machine. Number files to control order
(`10-auth.js`, `20-logging.js`). Dotfiles and extensions other than `.js`, `.cjs`, and
`.mjs` are ignored, and directory entries need an `index.js`, `index.cjs`, or `index.mjs`.
Every module uses a default export (ESM) or `module.exports` (CommonJS).

### Routes

Export a mount `path` and an Express Router or sub-app as `router`:

```js
// routes/api.js
import { Router } from 'express';

const router = Router();
router.get('/', (req, res) => res.send('hello'));

export default {
  path: '/api',
  router,
};
```

`router` may also be exported as a promise resolving to a Router or app; the loader awaits
it, so both module styles work everywhere. See
[Nesting routes by domain](#nesting-routes-by-domain).

### Middleware

Export a `middleware` function with `before`, `after`, or both set to `true`:

```js
// middleware/10-log.js
export default {
  before: true,
  after: true,
  middleware: (req, res, next) => {
    console.log(req.method, req.url);
    next();
  },
};
```

### Plugins

A plugin is stored under a camelCased key in `app.locals.plugins`, named after the file or
folder:

```js
// plugins/database.js
import { Pool } from 'pg';

export default new Pool({ connectionString: process.env.DATABASE_URL });
```

```js
const users = await app.locals.plugins.database.query('select * from users');
```

Plugins can be values or functions (anything except `undefined`) and load once at
startup. Empty names, collisions like `my-plugin.js` and `my_plugin.js`, and invalid
exports throw `LoaderError`.

## Options

`createApp(rootDir, options?)` takes your project root and optional folder overrides:

```js
const app = await createApp(import.meta.dirname, { routesDir: 'custom/routes' });
```

- `routesDir`, `middlewareDir`, and `pluginsDir` default to their names.
- Relative paths resolve against `rootDir`; absolute paths are used as-is.
- Empty or whitespace-only folder options throw a `TypeError`.
- The same options apply to the target forms of `createApp`; `pluginsDir` is ignored when
  the target is a Router.

`createApp` disables `x-powered-by` and does not listen, read TLS files, or log.

## Serving

For HTTP, call `app.listen()`. For HTTPS, pass the app to `https.createServer()`:

```js
import fs from 'node:fs';
import https from 'node:https';
import { createApp } from 'simpleexpress';

const app = await createApp(import.meta.dirname);
const server = https.createServer(
  { key: fs.readFileSync('key.pem'), cert: fs.readFileSync('cert.pem') },
  app,
);
server.listen(3000);
```

The returned app also mounts on existing HTTP servers or with WebSockets.

## Nesting routes by domain

A folder can mirror the app root: give it its own `routes/` and `middleware/` subfolders,
then pass it to `createApp` together with an existing **Router** (or app) to mount the
conventions onto that target:

```text
my-app/
  server.js
  routes/
  plugins/
  domains/
    users/
      routes/
      middleware/
```

```js
import { Router } from 'express';
import { createApp } from 'simpleexpress';

const users = await createApp(Router(), `${import.meta.dirname}/domains/users`);
app.use('/users', users);
```

The returned router is the same instance you passed in, now populated with that folder's
routes and middleware. Router mode never loads plugins — those always come from the host
app, and handlers inside a domain folder reach them through `req.app.locals.plugins`. A
stray `plugins/` folder inside a domain folder is ignored.

Passing an existing **app** instead mounts the full `createApp` semantics — plugins,
`x-powered-by`, and middleware — onto it, and resolves to that same app.

### Promise targets

`createApp` also accepts an app or router wrapped in a **promise**, so CommonJS (or any
code that cannot `await`) can compose without an async main:

```js
// server.js — CommonJS
const { createApp } = require('simpleexpress');

const appPromise = createApp(__dirname);
createApp(appPromise, `${__dirname}/extra`).then((app) => app.listen(3000));
```

**Always chain the final step (`listen`, an outer mount) onto the promise returned by the
last `createApp` call.** Dropping an intermediate promise and chaining onto an earlier one
lets requests arrive before the conventions are mounted.

### Route modules that export a promise

The `router` of a route module may be a promise resolving to a Router or app; the loader
awaits it. This is the CommonJS twin of top-level await:

```js
// routes/users.cjs
const { Router } = require('express');
const { createApp } = require('simpleexpress');

module.exports = {
  path: '/users',
  router: createApp(Router(), `${__dirname}/../domains/users`),
};
```

In ESM, top-level await works directly instead (in `.mjs` files or `type: "module"`
projects):

```js
// routes/users.mjs
import { Router } from 'express';
import { createApp } from 'simpleexpress';

const router = Router();
await createApp(router, `${import.meta.dirname}/../domains/users`);

export default { path: '/users', router };
```

Nesting is recursive, so do not point a domain folder at itself or at a folder containing
it — cycles would recurse forever.

### Parameterized mount paths

A module `path` is mounted with `app.use(path, router)` — an Express **prefix**, not a
route registration. `:params` inside it are consumed at the mount boundary, so a plain
router sees `req.params = {}` for them. Opt the module router in to see its own:

```js
const router = Router({ mergeParams: true });
// ...
export default { path: '/pets/:petId', router };
```

To share consumed values with nested modules, snapshot them under `res.locals.params` —
a single namespaced key, never top-level `res.locals` keys, because templates render
`res.locals` and a raw value there could collide with a scrubbed one another router
stored:

```js
// pets/middleware/10-snapshot.js
export default {
  before: true,
  middleware: (req, res, next) => {
    res.locals.params = { ...res.locals.params, ...req.params };
    next();
  },
};
```

Children read `res.locals.params.petId`. `req.params` accumulates across nesting only
when every router in the chain is created with `Router({ mergeParams: true })`.

## Errors

Loader failures throw a `LoaderError` with a message, the offending `filePath`, and any
original error as `cause`:

```js
import { LoaderError, createApp } from 'simpleexpress';

try {
  const app = await createApp(import.meta.dirname);
} catch (error) {
  if (error instanceof LoaderError) console.error(error.message, error.filePath);
  throw error;
}
```

## TypeScript

Pass a plugin shape to `createApp<Plugins>()` to type `app.locals.plugins` for that app.
Each app and sub-app gets its own interface, with no module augmentation to collide:

```ts
import path from 'node:path';
import { Router } from 'express';
import type { Pool } from 'pg';
import { createApp } from 'simpleexpress';
import type { AdminDatabase, AuditClient } from './admin/types.js';

interface MainPlugins {
  database: Pool;
}
interface AdminPlugins {
  database: AdminDatabase;
  audit: AuditClient;
}

const app = await createApp<MainPlugins>(import.meta.dirname);
app.locals.plugins.database.query('select 1');

const admin = await createApp<AdminPlugins>(Router(), path.join(import.meta.dirname, 'admin'));
app.use('/admin', admin);
```

`SimpleExpressApp<Plugins>` and `SimpleExpressRouter<Plugins>` are exported for annotating
helpers. Both brands are compile-time only: the app carries its plugins on `locals`, and
the router carries a phantom marker so `app.use('/admin', admin)` stays typed while the
router itself never pretends to have plugins at runtime. Express doesn't carry an app's
plugin type into `req.app`, so narrow `req.app.locals.plugins as MainPlugins` inside route
or middleware handlers. Single-app projects can still augment `PluginRegistry` globally,
but avoid it with multiple apps since augmentations merge project-wide.

## Agent Skill

The package ships an Agent Skill, `simpleexpress-domain-architecture`, that teaches AI
coding agents to organize Express 5 apps the simpleexpress way: domains as folders inside
`routes/`, colocated services and schemas, and recursive mounting.

Install it with the bundled CLI:

```sh
npx simpleexpress-skill          # symlink into .agents/skills/ and .claude/skills/
npx simpleexpress-skill --copy   # copy the files instead of symlinking
npx simpleexpress-skill --global # install into ~/.agents/skills/ and ~/.claude/skills/
npx simpleexpress-skill --help
```

Run the project form from the project root. By default the CLI creates relative
symlinks to the installed package and replaces them on re-run; use `--copy` when your
tooling cannot follow symlinks. `--global` installs the skill for every project on the
machine instead; it always copies, because a symlink into `node_modules` or the npx
cache breaks when the package is updated or removed. Both forms target
`.agents/skills/` (OpenCode and other tools that follow the Agent Skills standard) and
`.claude/skills/` (Claude Code) at the same time. The skill source also ships inside
the package under `skills/simpleexpress-domain-architecture/`, so you can copy it by
hand if you prefer.

## API reference

```ts
createApp<Plugins extends object = PluginRegistry>(
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;
createApp<Plugins extends object = PluginRegistry>(
  app: Express | Promise<Express>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;
createApp<Plugins extends object = PluginRegistry>(
  router: Router | Promise<Router>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressRouter<Plugins>>;
loadRoutes(dir: string): Promise<RouteModule[]>;
loadMiddleware(dir: string): Promise<MiddlewareModule[]>;
loadPlugins(dir: string): Promise<PluginRegistry>;

class LoaderError extends Error {
  readonly filePath: string | undefined;
  readonly cause: unknown;
}
interface RouteModule {
  path: string;
  router: Router | Express;
}
interface MiddlewareModule {
  before?: boolean;
  after?: boolean;
  middleware: RequestHandler;
}
interface CreateAppOptions {
  routesDir?: string;
  middlewareDir?: string;
  pluginsDir?: string;
}
interface PluginRegistry {
  [name: string]: unknown;
}
type SimpleExpressApp<Plugins extends object = PluginRegistry> = Express & {
  locals: Express.Locals & { plugins: Plugins };
};
interface SimpleExpressRouter<Plugins extends object = PluginRegistry> extends Router {
  /** Phantom marker for the host app's plugin shape. Never present at runtime. */
  readonly [simpleExpressPlugins]?: Plugins;
}
```

## Migrating from 1.x

Version 2.0 is a breaking release:

- Named exports only; the old `require('simpleexpress')(__dirname, noStart)` API is gone.
- `createApp` is async and only builds the app: no auto-server, yargs config, or banner.
  Express 5 and Node.js 20+ are required.
- Route modules use `router` (no `handler`); middleware must set `before`/`after` true.
- Invalid exports throw `LoaderError`.
- Entries sort by filename and need explicit index files; only `.js`, `.cjs`, `.mjs`
  modules execute.

## Development

```sh
npm install
npm run typecheck && npm run lint && npm run format
npm test              # builds, then runs Vitest
npm run test:coverage # builds, runs Vitest with 100% coverage enforced on src/
npm run build
```

Coverage reports are written to `coverage/` in text, LCOV, and HTML formats.

## License

ISC. Issues and pull requests are welcome.
