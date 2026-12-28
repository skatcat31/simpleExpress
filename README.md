# simpleExpress

simpleExpress takes the boilerplate out of setting up an Express 5 app. Put your routers
in `routes/`, your middleware in `middleware/`, and any helpers in `plugins/` — then call
`createApp()` and it wires them together for you.

You get a plain Express app back, so you decide how and when to listen. There's no hidden
startup, no config file, and no surprises.

- Written in TypeScript, with strict types.
- Works from both ESM and CommonJS, with declarations for each.
- Has no server-startup side effects: `createApp` returns an Express app, and you decide
  how and when to listen.
- Needs Node.js 20 or newer.

## Install

```sh
npm install simpleexpress
```

`express` 5 comes along as a dependency.

## Quick start

```js
import { createApp } from 'simpleexpress';

const app = await createApp(import.meta.dirname);

app.listen(3000, () => {
  console.log('Listening on http://localhost:3000');
});
```

CommonJS projects work the same way:

```js
const { createApp } = require('simpleexpress');

createApp(__dirname).then((app) => {
  app.listen(3000);
});
```

Your project only needs convention folders:

```text
my-app/
  server.js
  routes/        # required to serve routes
  middleware/    # optional
  plugins/       # optional
```

Missing folders are fine — they simply load nothing.

## A small guided tour

Let's build up a tiny app one piece at a time.

### Add a route

Drop a file in `routes/` and export the path to mount it at, plus an Express Router (or a
sub-app) to mount:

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

With that in place, `GET /api` responds with `hello`.

### Add some middleware

A middleware file exports a `middleware` function and says whether it runs `before`
routes, `after` routes, or both. At least one of `before` or `after` has to be `true`.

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

Now every request gets logged on the way in and on the way out.

### Add a plugin

A plugin's export is stored under a camelCased key in `app.locals.plugins`, named after
the file or folder. That makes plugins a natural home for a shared database pool or API
client:

```js
// plugins/database.js
import { Pool } from 'pg';

export default new Pool({ connectionString: process.env.DATABASE_URL });
```

```js
const users = await app.locals.plugins.database.query('select * from users');
```

Plugins can be values or functions — anything except `undefined` — and they're loaded
once when the app starts, so every route shares the same instance.

## Good to know

Here are the details that keep everything predictable.

simpleExpress reads the top level of each convention folder (it leaves subfolders alone)
and loads files in filename order, so loading and mounting happen the same way on every
machine. When order matters, number your files — `10-auth.js`, `20-logging.js`. Dotfiles
and files with extensions other than `.js`, `.cjs`, and `.mjs` are skipped.

Every convention module uses a default export (ESM) or `module.exports` (CommonJS). A
directory entry needs an `index.js`, `index.cjs`, or `index.mjs` inside it.

For routes, the module's `path` is where the router is mounted, and `router` is an
Express Router or sub-app.

For plugins, two things are worth knowing up front:

- A plugin name that camelCases to an empty string isn't allowed.
- Two plugins that end up with the same name — such as `my-plugin.js` and `my_plugin.js` —
  are an error rather than a silent overwrite.
- Each plugin must export something other than `undefined`.

When any of these go wrong, you'll get a `LoaderError` pointing at the file that caused
it (see [When something goes wrong](#when-something-goes-wrong)).

## Options

`createApp(rootDir, options?)` takes your project root and an optional object for folder
overrides:

```js
const app = await createApp(import.meta.dirname, {
  routesDir: 'custom/routes',
  middlewareDir: 'custom/middleware',
  pluginsDir: 'custom/plugins',
});
```

- `routesDir` defaults to `routes`.
- `middlewareDir` defaults to `middleware`.
- `pluginsDir` defaults to `plugins`.
- Relative paths are resolved against `rootDir`; absolute paths are used as-is.
- An empty or whitespace-only folder option throws a `TypeError`.

`createApp` disables the `x-powered-by` header, and it won't listen on a port, read TLS
files, or log anything. That's all left to you.

## Starting the server

### HTTP

```js
const app = await createApp(import.meta.dirname);
const server = app.listen(process.env.PORT ?? 3000);
```

### HTTPS

```js
import fs from 'node:fs';
import https from 'node:https';
import { createApp } from 'simpleexpress';

const app = await createApp(import.meta.dirname);
const server = https.createServer(
  {
    key: fs.readFileSync('path/to/key.pem'),
    cert: fs.readFileSync('path/to/cert.pem'),
  },
  app,
);
server.listen(3000);
```

Because `createApp` hands back a plain Express app, you can also mount it on an existing
HTTP server or pair it with WebSockets and other advanced HTTP setups.

## When something goes wrong

Loader failures throw a `LoaderError` with a clear message and the `filePath` that caused
it. If a convention module threw while being evaluated, that original error is kept as
`cause`, so you don't lose the stack trace.

```js
import { LoaderError, createApp } from 'simpleexpress';

try {
  const app = await createApp(import.meta.dirname);
} catch (error) {
  if (error instanceof LoaderError) {
    console.error(error.message, error.filePath);
  }
  throw error;
}
```

## TypeScript

All public types are exported:

```ts
import type {
  CreateAppOptions,
  MiddlewareModule,
  PluginRegistry,
  RouteModule,
} from 'simpleexpress';
```

`createApp` takes your plugin shape as a type argument and returns a `SimpleExpressApp`
whose `app.locals.plugins` is typed for that app. Keep each app's plugin interface next to
the app it describes — no module augmentation, and nothing for other apps to collide
with:

```ts
import type { Pool } from 'pg';
import { createApp } from 'simpleexpress';

interface MainPlugins {
  database: Pool;
}

const app = await createApp<MainPlugins>(import.meta.dirname);
app.locals.plugins.database.query('select 1');
```

Sub-apps work the same way, so a nested app can have a completely different plugin set —
even one that reuses a name like `database` with a different type:

```ts
import path from 'node:path';
import type { AdminDatabase, AuditClient } from './admin/types.js';

interface AdminPlugins {
  database: AdminDatabase;
  audit: AuditClient;
}

const admin = await createApp<AdminPlugins>(path.join(import.meta.dirname, 'admin'));
admin.locals.plugins.audit.record('admin loaded');
app.use('/admin', admin);
```

Express doesn't carry an app's plugin type into `req.app`, so narrow
`req.app.locals.plugins` to the interface you passed to `createApp` when you need typed
plugins inside a route or middleware module:

```ts
router.get('/', (req, res) => {
  const { database } = req.app.locals.plugins as MainPlugins;
  // ...
});
```

Single-app projects can still augment `PluginRegistry` globally for compatibility, but
avoid it once you have more than one app or sub-app — module augmentations merge across
the whole project:

```ts
import type { Pool } from 'pg';

declare module 'simpleexpress' {
  interface PluginRegistry {
    database: Pool;
  }
}
```

## API reference

```ts
createApp<Plugins extends object = PluginRegistry>(
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;

loadRoutes(dir: string): Promise<RouteModule[]>;
loadMiddleware(dir: string): Promise<MiddlewareModule[]>;
loadPlugins(dir: string): Promise<PluginRegistry>;

class LoaderError extends Error {
  readonly filePath: string | undefined;
  readonly cause: unknown;
}
```

```ts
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
```

## Migrating from 1.x

Version 2.0 is a breaking release:

- Use named exports: `import { createApp } from 'simpleexpress'`. The old
  `require('simpleexpress')(__dirname, noStart)` default-call API is gone.
- `createApp` is async and only builds the app. It no longer starts a server
  automatically, reads `package.json` configuration through yargs, or logs a startup
  banner. Call `app.listen()` or `https.createServer()` yourself.
- Express 5 and Node.js 20+ are required.
- Route modules use `router`; the `handler` alias was removed.
- Middleware modules must explicitly set `before` and/or `after` to `true`.
- Invalid exports now throw `LoaderError` instead of being silently ignored or failing
  with a generic error.
- Entries load in sorted filename order instead of filesystem order. Directory entries
  need an explicit index file.
- Convention modules may be `.js`, `.cjs`, or `.mjs`; TypeScript source files are not
  executed directly.

## Development

```sh
npm install
npm run typecheck
npm run build
npm test              # builds the package, then runs Vitest
npm run test:coverage # builds, runs Vitest with V8 coverage, enforces 100% on src/
npm run lint
npm run format
```

Coverage reports are written to `coverage/` in text, LCOV, and HTML formats. The build
enforces 100% statement, branch, function, and line coverage across `src/` (excluding the
type-only `src/types.ts`).

## License

ISC. Issues and pull requests are welcome.
