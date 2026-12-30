import path from 'node:path';
import express from 'express';
import type { Express, Router } from 'express';
import { loadMiddleware, loadPlugins, loadRoutes } from './loader.js';
import type {
  CreateAppOptions,
  MiddlewareModule,
  PluginRegistry,
  RouteModule,
  SimpleExpressApp,
  SimpleExpressRouter,
} from './types.js';

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Parameter '${name}' must be a non-empty string.`);
  }
}

function assertOptions(value: unknown): asserts value is CreateAppOptions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError("Parameter 'options' must be an object.");
  }
}

function resolveConventionDir(
  rootDir: string,
  override: string | undefined,
  optionName: string,
  defaultFolder: string,
): string {
  if (override !== undefined) {
    if (typeof override !== 'string' || override.trim().length === 0) {
      throw new TypeError(`Option '${optionName}' must be a non-empty string.`);
    }
    return path.resolve(rootDir, override);
  }
  return path.resolve(rootDir, defaultFolder);
}

function isExpressApp(value: unknown): value is Express {
  return (
    typeof value === 'function' &&
    typeof (value as Express).locals === 'object' &&
    (value as Express).locals !== null &&
    typeof (value as Express).set === 'function'
  );
}

function isExpressRouter(value: unknown): value is Router {
  return (
    !isExpressApp(value) &&
    typeof value === 'function' &&
    typeof (value as Router).use === 'function'
  );
}

/**
 * Mount conventions onto a target in deterministic order: `before` middleware,
 * then routes, then `after` middleware.
 */
function mountConventions(
  target: Router,
  middleware: MiddlewareModule[],
  routes: RouteModule[],
): void {
  for (const entry of middleware) {
    if (entry.before === true) {
      target.use(entry.middleware);
    }
  }

  for (const route of routes) {
    target.use(route.path, route.router);
  }

  for (const entry of middleware) {
    if (entry.after === true) {
      target.use(entry.middleware);
    }
  }
}

/**
 * Create an Express app by loading the routes, middleware, and plugins convention
 * folders from `rootDir`. This function has no network or logging side effects.
 */
export async function createApp<Plugins extends object = PluginRegistry>(
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;

/**
 * Mount the routes, middleware, and plugins convention folders of `rootDir` onto an
 * existing Express app, or onto the app a promise resolves to. Chain the final step
 * (listening, further mounting) onto the returned promise so it never races the
 * conventions being loaded.
 */
export async function createApp<Plugins extends object = PluginRegistry>(
  app: Express | Promise<Express>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;

/**
 * Mount the routes and middleware convention folders of `rootDir` onto an existing
 * Router, or onto the router a promise resolves to. Routers never load plugins:
 * those come from the host app and are reachable in handlers through
 * `req.app.locals.plugins`. Chain the final step onto the returned promise so it
 * never races the conventions being loaded.
 */
export async function createApp<Plugins extends object = PluginRegistry>(
  router: Router | Promise<Router>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressRouter<Plugins>>;

export async function createApp<Plugins extends object = PluginRegistry>(
  target: string | Express | Router | Promise<Express> | Promise<Router>,
  rootDirOrOptions?: string | CreateAppOptions,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins> | SimpleExpressRouter<Plugins>> {
  if (typeof target === 'string') {
    assertNonEmptyString(target, 'rootDir');
    const appOptions = rootDirOrOptions === undefined ? {} : rootDirOrOptions;
    assertOptions(appOptions);

    const routesDir = resolveConventionDir(target, appOptions.routesDir, 'routesDir', 'routes');
    const middlewareDir = resolveConventionDir(
      target,
      appOptions.middlewareDir,
      'middlewareDir',
      'middleware',
    );
    const pluginsDir = resolveConventionDir(target, appOptions.pluginsDir, 'pluginsDir', 'plugins');

    const routes = await loadRoutes(routesDir);
    const middleware = await loadMiddleware(middlewareDir);
    const plugins = await loadPlugins(pluginsDir);

    const app = express();
    app.disable('x-powered-by');
    app.locals.plugins = plugins;
    mountConventions(app, middleware, routes);

    // Plugins are loaded dynamically, so the caller-supplied shape cannot be checked here.
    return app as SimpleExpressApp<Plugins>;
  }

  assertNonEmptyString(rootDirOrOptions, 'rootDir');
  const targetOptions = options === undefined ? {} : options;
  assertOptions(targetOptions);

  // A plain app or router passes through `await` untouched; a promise unwraps.
  const resolved = await target;

  const routesDir = resolveConventionDir(
    rootDirOrOptions,
    targetOptions.routesDir,
    'routesDir',
    'routes',
  );
  const middlewareDir = resolveConventionDir(
    rootDirOrOptions,
    targetOptions.middlewareDir,
    'middlewareDir',
    'middleware',
  );

  if (isExpressApp(resolved)) {
    const pluginsDir = resolveConventionDir(
      rootDirOrOptions,
      targetOptions.pluginsDir,
      'pluginsDir',
      'plugins',
    );

    const routes = await loadRoutes(routesDir);
    const middleware = await loadMiddleware(middlewareDir);
    const plugins = await loadPlugins(pluginsDir);

    resolved.disable('x-powered-by');
    resolved.locals.plugins = plugins;
    mountConventions(resolved, middleware, routes);

    return resolved as SimpleExpressApp<Plugins>;
  }

  if (isExpressRouter(resolved)) {
    const routes = await loadRoutes(routesDir);
    const middleware = await loadMiddleware(middlewareDir);
    mountConventions(resolved, middleware, routes);

    return resolved as SimpleExpressRouter<Plugins>;
  }

  throw new TypeError("Parameter 'target' must be an Express app or Router, or a promise of one.");
}
