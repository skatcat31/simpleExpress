import type { Express, RequestHandler, Router } from 'express';

/**
 * A module in the `routes/` convention folder.
 *
 * On disk, `router` may also be exported as a promise resolving to a Router or
 * app (useful in CommonJS, where top-level await is unavailable); `loadRoutes`
 * awaits it, so the loaded shape is always concrete.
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

declare const simpleExpressPlugins: unique symbol;

/**
 * A Router branded with the host app's plugin shape passed to `createApp<Plugins>()`.
 * The brand is a compile-time phantom: it is never present at runtime. Like
 * `SimpleExpressApp`, each call site gets its own type, so routers mounted on
 * different apps can expect different plugin sets.
 */
export interface SimpleExpressRouter<Plugins extends object = PluginRegistry> extends Router {
  /** Phantom marker for the host app's plugin shape. Never present at runtime. */
  readonly [simpleExpressPlugins]?: Plugins;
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
