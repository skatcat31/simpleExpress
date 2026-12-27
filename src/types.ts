import type { Express, RequestHandler, Router } from 'express';

/**
 * A module in the `routes/` convention folder.
 */
export interface RouteModule {
  /** Mount path passed to `app.use`, for example `'/api'`. */
  path: string;
  /** An Express Router or sub-app. */
  router: Router | Express;
}

/**
 * A module in the `middleware/` convention folder.
 * At least one of `before` or `after` must be `true`.
 */
export interface MiddlewareModule {
  /** When true, this middleware runs before mounted routes. */
  before?: boolean;
  /** When true, this middleware runs after mounted routes. */
  after?: boolean;
  /** The Express middleware function. */
  middleware: RequestHandler;
}

/**
 * Helpers loaded from the `plugins/` convention folder.
 * Augment this interface to add types for your own plugins.
 */
export interface PluginRegistry {
  [name: string]: unknown;
}

export interface CreateAppOptions {
  /** Routes directory, relative to `rootDir` unless absolute. Defaults to `'routes'`. */
  routesDir?: string;
  /** Middleware directory, relative to `rootDir` unless absolute. Defaults to `'middleware'`. */
  middlewareDir?: string;
  /** Plugins directory, relative to `rootDir` unless absolute. Defaults to `'plugins'`. */
  pluginsDir?: string;
}

declare global {
  namespace Express {
    interface Locals {
      plugins: PluginRegistry;
    }
  }
}
