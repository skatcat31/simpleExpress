import type { Stats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Express, RequestHandler, Router } from 'express';
import { LoaderError } from './errors.js';
import type { MiddlewareModule, PluginRegistry, RouteModule } from './types.js';

const MODULE_EXTENSIONS = new Set(['.js', '.cjs', '.mjs']);
const INDEX_FILES = ['index.js', 'index.cjs', 'index.mjs'] as const;

interface ConventionEntry {
  /** Filename without extension, or directory name. */
  baseName: string;
  filePath: string;
}

/** A validated route module before promise routers are awaited. */
interface PendingRouteModule {
  path: string;
  router: Router | Express | PromiseLike<Router | Express>;
}

function assertNonEmptyString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Parameter '${name}' must be a non-empty string.`);
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Camelcase a string based on regex triggers.
 * Based on code courtesy of Vitaly Tomilov (https://github.com/vitaly-t/).
 */
function camelize(text: string): string {
  const camel = text.replace(/[-_\s.]+(.)?/g, (_match, chr: string | undefined) =>
    chr ? chr.toUpperCase() : '',
  );
  return camel.charAt(0).toLowerCase() + camel.slice(1);
}

/**
 * A variable-safe version of camelize. Empty or invalid names produce an empty string.
 */
function camelizeVar(text: string): string {
  const cleaned = text.replace(/[^a-zA-Z0-9$_\s.-]/g, '').replace(/^[0-9_\s.-]+/, '');
  return camelize(cleaned);
}

async function resolveDirectoryIndex(directoryPath: string): Promise<string> {
  for (const indexFile of INDEX_FILES) {
    const candidate = path.join(directoryPath, indexFile);
    try {
      const stats = await stat(candidate);
      if (stats.isFile()) {
        return candidate;
      }
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        throw new LoaderError(`Failed to inspect convention directory: ${directoryPath}`, {
          filePath: candidate,
          cause: error,
        });
      }
    }
  }

  throw new LoaderError(
    `Convention directory has no index module (expected one of ${INDEX_FILES.join(', ')}): ${directoryPath}`,
    { filePath: directoryPath },
  );
}

async function enumerateEntries(dir: string): Promise<ConventionEntry[]> {
  assertNonEmptyString(dir, 'dir');

  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return [];
    }
    throw new LoaderError(`Failed to read convention directory: ${dir}`, {
      filePath: dir,
      cause: error,
    });
  }

  const entries: ConventionEntry[] = [];
  for (const entryName of names.sort()) {
    if (entryName.startsWith('.')) {
      continue;
    }

    const fullPath = path.join(dir, entryName);
    let stats: Stats;
    try {
      stats = await stat(fullPath);
    } catch (error) {
      throw new LoaderError(`Failed to inspect convention entry: ${fullPath}`, {
        filePath: fullPath,
        cause: error,
      });
    }

    if (stats.isDirectory()) {
      const filePath = await resolveDirectoryIndex(fullPath);
      entries.push({ baseName: entryName, filePath });
    } else if (stats.isFile()) {
      const extension = path.extname(entryName).toLowerCase();
      if (!MODULE_EXTENSIONS.has(extension)) {
        continue;
      }
      entries.push({
        baseName: entryName.slice(0, entryName.length - extension.length),
        filePath: fullPath,
      });
    }
  }

  return entries;
}

async function loadDefaultExport(filePath: string): Promise<unknown> {
  let moduleNamespace: unknown;
  try {
    moduleNamespace = await import(pathToFileURL(filePath).href);
  } catch (error) {
    throw new LoaderError(`Failed to load convention module: ${filePath}`, {
      filePath,
      cause: error,
    });
  }

  if (!isRecord(moduleNamespace) || !('default' in moduleNamespace)) {
    throw new LoaderError(
      `Convention module must have a default export or module.exports: ${filePath}`,
      { filePath },
    );
  }

  return moduleNamespace.default;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

function validateRouteModule(value: unknown, filePath: string): PendingRouteModule {
  if (!isRecord(value)) {
    throw new LoaderError(`Route module must export an object: ${filePath}`, { filePath });
  }

  const { path: routePath, router } = value;
  if (typeof routePath !== 'string' || routePath.trim().length === 0) {
    throw new LoaderError(`Route module must export a non-empty string 'path': ${filePath}`, {
      filePath,
    });
  }
  if (typeof router !== 'function' && !isThenable(router)) {
    throw new LoaderError(
      `Route module must export a 'router' function or a promise of one (Express Router or app): ${filePath}`,
      { filePath },
    );
  }

  return {
    path: routePath,
    router: router as PendingRouteModule['router'],
  };
}

function validateMiddlewareModule(value: unknown, filePath: string): MiddlewareModule {
  if (!isRecord(value)) {
    throw new LoaderError(`Middleware module must export an object: ${filePath}`, { filePath });
  }

  const { before, after, middleware } = value;
  if (before !== undefined && typeof before !== 'boolean') {
    throw new LoaderError(`Middleware module 'before' must be a boolean: ${filePath}`, {
      filePath,
    });
  }
  if (after !== undefined && typeof after !== 'boolean') {
    throw new LoaderError(`Middleware module 'after' must be a boolean: ${filePath}`, {
      filePath,
    });
  }
  if (before !== true && after !== true) {
    throw new LoaderError(
      `Middleware module must set 'before' and/or 'after' to true: ${filePath}`,
      { filePath },
    );
  }
  if (typeof middleware !== 'function') {
    throw new LoaderError(`Middleware module must export a 'middleware' function: ${filePath}`, {
      filePath,
    });
  }

  const result: MiddlewareModule = {
    middleware: middleware as RequestHandler,
  };
  if (before === true) {
    result.before = true;
  }
  if (after === true) {
    result.after = true;
  }
  return result;
}

/**
 * Load route modules from a convention directory.
 * Entries are sorted by filename so mounting order is deterministic.
 * A module whose `router` is a promise is awaited, so returned routers are concrete.
 */
export async function loadRoutes(dir: string): Promise<RouteModule[]> {
  const entries = await enumerateEntries(dir);
  const routes: RouteModule[] = [];

  for (const entry of entries) {
    const value = await loadDefaultExport(entry.filePath);
    const route = validateRouteModule(value, entry.filePath);
    const router = await route.router;

    if (typeof router !== 'function') {
      throw new LoaderError(
        `Route module 'router' promise must resolve to an Express Router or app: ${entry.filePath}`,
        { filePath: entry.filePath },
      );
    }

    routes.push({ path: route.path, router });
  }

  return routes;
}

/**
 * Load middleware modules from a convention directory.
 * Entries are sorted by filename so execution order is deterministic.
 */
export async function loadMiddleware(dir: string): Promise<MiddlewareModule[]> {
  const entries = await enumerateEntries(dir);
  const middleware: MiddlewareModule[] = [];

  for (const entry of entries) {
    const value = await loadDefaultExport(entry.filePath);
    middleware.push(validateMiddlewareModule(value, entry.filePath));
  }

  return middleware;
}

/**
 * Load plugin modules from a convention directory into a camelCased registry.
 */
export async function loadPlugins(dir: string): Promise<PluginRegistry> {
  const entries = await enumerateEntries(dir);
  const plugins: PluginRegistry = {};

  for (const entry of entries) {
    const key = camelizeVar(entry.baseName);
    if (key.length === 0) {
      throw new LoaderError(
        `Plugin name does not produce a valid camelCase identifier: ${entry.filePath}`,
        { filePath: entry.filePath },
      );
    }
    if (Object.prototype.hasOwnProperty.call(plugins, key)) {
      throw new LoaderError(`Duplicate plugin name '${key}': ${entry.filePath}`, {
        filePath: entry.filePath,
      });
    }

    const value = await loadDefaultExport(entry.filePath);
    if (value === undefined) {
      throw new LoaderError(`Plugin module must export a value: ${entry.filePath}`, {
        filePath: entry.filePath,
      });
    }
    plugins[key] = value;
  }

  return plugins;
}
