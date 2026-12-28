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
 *
 * Prefer passing an app-specific plugin shape to `createApp<Plugins>()` instead of
 * augmenting this interface; module augmentations merge globally and collide when a
 * project has multiple apps or sub-apps with different plugins.
 */
export interface PluginRegistry {
  [name: string]: unknown;
}

/**
 * An Express app whose `locals.plugins` is typed with the plugin shape passed to
 * `createApp<Plugins>()`. Each app gets its own type, so nested apps can have
 * different plugin sets.
 */
export type SimpleExpressApp<Plugins extends object = PluginRegistry> = Express & {
  locals: Express.Locals & { plugins: Plugins };
};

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
