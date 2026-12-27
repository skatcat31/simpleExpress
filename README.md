# simpleExpress

A small, convention-based loader for Express 5 applications. Instead of wiring up every
router, middleware function, and helper by hand, `simpleexpress` scans conventional
folders for you.

- Written in TypeScript with strict types.
- Ships as a dual ESM and CommonJS package with declarations for both.
- Has no server-startup side effects: `createApp` returns an Express app, and you decide
  how and when to listen.
- Requires Node.js 20 or newer.

## Install

```sh
npm install simpleexpress
```

`express` 5 is included as a dependency.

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

Missing convention folders are allowed and simply load nothing.

## Conventions

Convention folders are scanned non-recursively and sorted by entry filename using code
unit order, so loading and mounting order is deterministic. Use numeric prefixes such as
`10-auth.js` and `20-logging.js` to control order. Dotfiles and files with extensions other
than `.js`, `.cjs`, and `.mjs` are ignored.

Every convention module must have a default export (ESM) or `module.exports` (CommonJS).
A directory entry must contain an `index.js`, `index.cjs`, or `index.mjs` file.

### Routes

A route module exports an object with a mount `path` and an Express Router or sub-app as
`router`:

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

### Middleware

A middleware module exports a `middleware` function and marks whether it runs `before`
routes, `after` routes, or both. At least one of `before` or `after` must be `true`.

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

A plugin module's default export is stored under a camelCased key derived from the file or
folder name in `app.locals.plugins`:

```js
// plugins/greeter.js
export default (name) => `hello ${name}`;
```

```js
app.locals.plugins.greeter('Ada');
```

Plugin names that camelCase to an empty string are rejected, as are collisions such as
`my-plugin.js` and `my_plugin.js`. Each plugin module must export a value other than
`undefined`.

## Options

`createApp(rootDir, options?)` takes the project root and an optional object with folder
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
- Empty or whitespace-only folder options throw a `TypeError`.

`createApp` disables the `x-powered-by` header and does not listen on a port, read TLS
files, or log anything.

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

Because `createApp` returns a plain Express app, you can also mount it on an existing
HTTP server or use it with WebSockets and other advanced HTTP setups.

## Errors

Loader failures throw a `LoaderError` with a clear message and the offending `filePath`.
Errors thrown while evaluating a convention module are preserved as `cause`.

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

`app.locals.plugins` is typed as `PluginRegistry`. Augment the interface to describe your
own plugins:

```ts
declare module 'simpleexpress' {
  interface PluginRegistry {
    greeter: (name: string) => string;
  }
}
```

## API reference

```ts
createApp(rootDir: string, options?: CreateAppOptions): Promise<Express>;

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

ISC
