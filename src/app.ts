import path from 'node:path';
import express from 'express';
import { loadMiddleware, loadPlugins, loadRoutes } from './loader.js';
import type { CreateAppOptions, PluginRegistry, SimpleExpressApp } from './types.js';

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Parameter '${name}' must be a non-empty string.`);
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

/**
 * Create an Express app by loading the routes, middleware, and plugins convention folders.
 * This function has no network or logging side effects.
 */
export async function createApp<Plugins extends object = PluginRegistry>(
  rootDir: string,
  options: CreateAppOptions = {},
): Promise<SimpleExpressApp<Plugins>> {
  assertNonEmptyString(rootDir, 'rootDir');
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new TypeError("Parameter 'options' must be an object.");
  }

  const routesDir = resolveConventionDir(rootDir, options.routesDir, 'routesDir', 'routes');
  const middlewareDir = resolveConventionDir(
    rootDir,
    options.middlewareDir,
    'middlewareDir',
    'middleware',
  );
  const pluginsDir = resolveConventionDir(rootDir, options.pluginsDir, 'pluginsDir', 'plugins');

  const routes = await loadRoutes(routesDir);
  const middleware = await loadMiddleware(middlewareDir);
  const plugins = await loadPlugins(pluginsDir);

  const app = express();
  app.disable('x-powered-by');
  app.locals.plugins = plugins;

  for (const entry of middleware) {
    if (entry.before === true) {
      app.use(entry.middleware);
    }
  }

  for (const route of routes) {
    app.use(route.path, route.router);
  }

  for (const entry of middleware) {
    if (entry.after === true) {
      app.use(entry.middleware);
    }
  }

  // Plugins are loaded dynamically, so the caller-supplied shape cannot be checked here.
  return app as SimpleExpressApp<Plugins>;
}
