import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LoaderError, loadMiddleware, loadPlugins, loadRoutes } from '../src/index.js';
import { withFixture } from './helpers.js';

describe('loadRoutes', () => {
  it('returns an empty array when the directory does not exist', async () => {
    await withFixture({}, async (root) => {
      await expect(loadRoutes(path.join(root, 'missing'))).resolves.toEqual([]);
    });
  });

  it('loads CJS, ESM, and directory entries in deterministic order', async () => {
    await withFixture(
      {
        'routes/b.mjs': `export default { path: '/b', router: () => {} };`,
        'routes/a.cjs': `module.exports = { path: '/a', router: () => {} };`,
        'routes/c/index.cjs': `module.exports = { path: '/c', router: () => {} };`,
        'routes/.hidden.js': `throw new Error('hidden file should not load');`,
        'routes/readme.md': `not a module`,
      },
      async (root) => {
        const routes = await loadRoutes(path.join(root, 'routes'));
        expect(routes.map((route) => route.path)).toEqual(['/a', '/b', '/c']);
        for (const route of routes) {
          expect(typeof route.router).toBe('function');
        }
      },
    );
  });

  it('loads ESM .js files from a type: module project', async () => {
    await withFixture(
      {
        'package.json': JSON.stringify({ type: 'module' }),
        'routes/hello.js': `export default { path: '/hello', router: () => {} };`,
      },
      async (root) => {
        const routes = await loadRoutes(path.join(root, 'routes'));
        expect(routes.map((route) => route.path)).toEqual(['/hello']);
      },
    );
  });

  it('rejects a route module without a default export', async () => {
    await withFixture({ 'routes/no-default.mjs': `export const path = '/x';` }, async (root) => {
      const routesDir = path.join(root, 'routes');
      const result = loadRoutes(routesDir);
      await expect(result).rejects.toBeInstanceOf(LoaderError);
      await expect(result).rejects.toThrow('default export');
      await expect(result).rejects.toMatchObject({
        filePath: path.join(routesDir, 'no-default.mjs'),
      });
    });
  });

  it('skips a directory named index.js and uses the next index candidate', async () => {
    await withFixture(
      {
        'routes/d/index.js/.keep': '',
        'routes/d/index.cjs': `module.exports = { path: '/d', router: () => {} };`,
      },
      async (root) => {
        const routes = await loadRoutes(path.join(root, 'routes'));
        expect(routes.map((route) => route.path)).toEqual(['/d']);
      },
    );
  });

  it('rejects a route module that does not export an object', async () => {
    await withFixture({ 'routes/bad.cjs': `module.exports = 42;` }, async (root) => {
      await expect(loadRoutes(path.join(root, 'routes'))).rejects.toThrow(
        'Route module must export an object',
      );
    });
  });

  it('rejects an empty, whitespace, or non-string route path', async () => {
    for (const exportedPath of [`'   '`, '123']) {
      await withFixture(
        { 'routes/bad.cjs': `module.exports = { path: ${exportedPath}, router: () => {} };` },
        async (root) => {
          await expect(loadRoutes(path.join(root, 'routes'))).rejects.toThrow(
            "non-empty string 'path'",
          );
        },
      );
    }
  });

  it('rejects a convention directory path that is actually a file', async () => {
    await withFixture({ 'not-a-dir.txt': 'not a directory' }, async (root) => {
      await expect(loadRoutes(path.join(root, 'not-a-dir.txt'))).rejects.toThrow(
        'Failed to read convention directory',
      );
    });
  });

  it.skipIf(process.platform === 'win32')(
    'wraps stat failures for a broken symlink entry',
    async () => {
      await withFixture({ 'routes/.keep': '' }, async (root) => {
        const linkPath = path.join(root, 'routes', 'broken.js');
        await mkdir(path.join(root, 'routes'), { recursive: true });
        await symlink(path.join(root, 'missing-target'), linkPath);

        const error: unknown = await loadRoutes(path.join(root, 'routes')).catch(
          (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(LoaderError);
        if (!(error instanceof LoaderError)) {
          throw new Error('Expected a LoaderError');
        }
        expect(error.message).toContain('Failed to inspect convention entry');
        expect(error.filePath).toBe(linkPath);
      });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'wraps non-ENOENT errors while inspecting directory index files',
    async () => {
      await withFixture({ 'routes/loop/.keep': '' }, async (root) => {
        const directoryIndex = path.join(root, 'routes', 'loop', 'index.js');
        await symlink('index.js', directoryIndex);

        const error: unknown = await loadRoutes(path.join(root, 'routes')).catch(
          (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(LoaderError);
        if (!(error instanceof LoaderError)) {
          throw new Error('Expected a LoaderError');
        }
        expect(error.message).toContain('Failed to inspect convention directory');
        expect(error.filePath).toBe(directoryIndex);
      });
    },
  );

  it('rejects a route module without a router function', async () => {
    await withFixture({ 'routes/bad.cjs': `module.exports = { path: '/x' };` }, async (root) => {
      const routesDir = path.join(root, 'routes');
      await expect(loadRoutes(routesDir)).rejects.toMatchObject({
        filePath: path.join(routesDir, 'bad.cjs'),
      });
      await expect(loadRoutes(routesDir)).rejects.toThrow("'router' function");
    });
  });

  it('awaits a router exported as a promise', async () => {
    await withFixture(
      {
        'routes/p.cjs': `module.exports = { path: '/p', router: Promise.resolve(() => {}) };`,
        'routes/q.mjs': `export default { path: '/q', router: Promise.resolve(() => {}) };`,
      },
      async (root) => {
        const routes = await loadRoutes(path.join(root, 'routes'));
        expect(routes.map((route) => route.path)).toEqual(['/p', '/q']);
        for (const route of routes) {
          expect(typeof route.router).toBe('function');
        }
      },
    );
  });

  it('rejects a router promise that resolves to a non-function', async () => {
    await withFixture(
      { 'routes/bad.cjs': `module.exports = { path: '/x', router: Promise.resolve(42) };` },
      async (root) => {
        const routesDir = path.join(root, 'routes');
        await expect(loadRoutes(routesDir)).rejects.toThrow(
          'promise must resolve to an Express Router or app',
        );
        await expect(loadRoutes(routesDir)).rejects.toMatchObject({
          filePath: path.join(routesDir, 'bad.cjs'),
        });
      },
    );
  });

  it('rejects a router that is neither a function nor a promise', async () => {
    for (const routerValue of ['42', 'null', '{}', '{ then: 42 }']) {
      await withFixture(
        { 'routes/bad.cjs': `module.exports = { path: '/x', router: ${routerValue} };` },
        async (root) => {
          await expect(loadRoutes(path.join(root, 'routes'))).rejects.toThrow("'router' function");
        },
      );
    }
  });

  it('awaits top-level await in ESM modules before validating the export', async () => {
    await withFixture(
      {
        'routes/tla.mjs': `
          await new Promise((resolve) => setTimeout(resolve, 5));
          export default { path: '/tla', router: () => {} };
        `,
      },
      async (root) => {
        const routes = await loadRoutes(path.join(root, 'routes'));
        expect(routes).toHaveLength(1);
        expect(routes[0]?.path).toBe('/tla');
        expect(typeof routes[0]?.router).toBe('function');
      },
    );
  });

  it('wraps module evaluation errors in LoaderError', async () => {
    await withFixture({ 'routes/broken.cjs': `throw new Error('boom');` }, async (root) => {
      const routesDir = path.join(root, 'routes');
      const error: unknown = await loadRoutes(routesDir).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(LoaderError);
      if (!(error instanceof LoaderError)) {
        throw new Error('Expected a LoaderError');
      }
      expect(error.filePath).toBe(path.join(routesDir, 'broken.cjs'));
      expect(error.cause).toBeInstanceOf(Error);
      expect((error.cause as Error).message).toBe('boom');
    });
  });

  it('rejects a directory without an index module', async () => {
    await withFixture({ 'routes/empty/keep.txt': 'not a module' }, async (root) => {
      await expect(loadRoutes(path.join(root, 'routes'))).rejects.toThrow('no index module');
    });
  });
});

describe('loadMiddleware', () => {
  it('loads before, after, and both middleware descriptors', async () => {
    await withFixture(
      {
        'middleware/10-before.cjs': `module.exports = { before: true, middleware: () => {} };`,
        'middleware/20-after.mjs': `export default { after: true, middleware: () => {} };`,
        'middleware/30-both.cjs': `module.exports = { before: true, after: true, middleware: () => {} };`,
      },
      async (root) => {
        const middleware = await loadMiddleware(path.join(root, 'middleware'));
        expect(middleware).toHaveLength(3);
        expect(middleware[0]).toMatchObject({ before: true });
        expect(middleware[1]).toMatchObject({ after: true });
        expect(middleware[2]).toMatchObject({ before: true, after: true });
      },
    );
  });

  it('requires before and/or after to be true', async () => {
    await withFixture(
      { 'middleware/no-flags.cjs': `module.exports = { middleware: () => {} };` },
      async (root) => {
        await expect(loadMiddleware(path.join(root, 'middleware'))).rejects.toThrow(
          "must set 'before' and/or 'after' to true",
        );
      },
    );
  });

  it('rejects non-boolean before and after values', async () => {
    await withFixture(
      { 'middleware/bad-before.cjs': `module.exports = { before: 'yes', middleware: () => {} };` },
      async (root) => {
        await expect(loadMiddleware(path.join(root, 'middleware'))).rejects.toThrow(
          "'before' must be a boolean",
        );
      },
    );
    await withFixture(
      { 'middleware/bad-after.cjs': `module.exports = { after: 1, middleware: () => {} };` },
      async (root) => {
        await expect(loadMiddleware(path.join(root, 'middleware'))).rejects.toThrow(
          "'after' must be a boolean",
        );
      },
    );
  });

  it('rejects a middleware descriptor without a function', async () => {
    await withFixture(
      { 'middleware/bad.cjs': `module.exports = { before: true, middleware: 1 };` },
      async (root) => {
        await expect(loadMiddleware(path.join(root, 'middleware'))).rejects.toThrow(
          "'middleware' function",
        );
      },
    );
  });

  it('rejects a middleware module that does not export an object', async () => {
    await withFixture({ 'middleware/bad.cjs': `module.exports = () => {};` }, async (root) => {
      await expect(loadMiddleware(path.join(root, 'middleware'))).rejects.toThrow(
        'Middleware module must export an object',
      );
    });
  });
});

describe('loadPlugins', () => {
  it('loads plugins under camelCased names', async () => {
    await withFixture(
      {
        'plugins/my-plugin.cjs': `module.exports = (name) => 'hello ' + name;`,
        'plugins/logger.mjs': `export default (message) => message;`,
        'plugins/user_profile.cjs': `module.exports = { active: true };`,
        'plugins/01-config.cjs': `module.exports = { enabled: true };`,
        'plugins/helpers/index.cjs': `module.exports = { help: () => 'ok' };`,
      },
      async (root) => {
        const plugins = await loadPlugins(path.join(root, 'plugins'));
        expect(Object.keys(plugins).sort()).toEqual([
          'config',
          'helpers',
          'logger',
          'myPlugin',
          'userProfile',
        ]);
        expect(typeof plugins.myPlugin).toBe('function');
        expect(plugins.userProfile).toEqual({ active: true });
        expect(plugins.config).toEqual({ enabled: true });
      },
    );
  });

  it('rejects camelCase collisions between plugins', async () => {
    await withFixture(
      {
        'plugins/my-plugin.cjs': `module.exports = () => 'one';`,
        'plugins/my_plugin.cjs': `module.exports = () => 'two';`,
      },
      async (root) => {
        await expect(loadPlugins(path.join(root, 'plugins'))).rejects.toThrow(
          "Duplicate plugin name 'myPlugin'",
        );
      },
    );
  });

  it('rejects plugin names that camelize to an empty string', async () => {
    await withFixture({ 'plugins/01.cjs': `module.exports = () => {};` }, async (root) => {
      await expect(loadPlugins(path.join(root, 'plugins'))).rejects.toThrow(
        'valid camelCase identifier',
      );
    });
  });

  it('handles plugin names with a trailing separator', async () => {
    await withFixture({ 'plugins/trailing-.cjs': `module.exports = () => 'ok';` }, async (root) => {
      const plugins = await loadPlugins(path.join(root, 'plugins'));
      expect(Object.keys(plugins)).toEqual(['trailing']);
    });
  });

  it('rejects a plugin module without a default export', async () => {
    await withFixture(
      { 'plugins/no-default.mjs': `export const helper = () => {};` },
      async (root) => {
        await expect(loadPlugins(path.join(root, 'plugins'))).rejects.toThrow('default export');
      },
    );
  });

  it('rejects a plugin that exports undefined', async () => {
    await withFixture({ 'plugins/nothing.mjs': `export default undefined;` }, async (root) => {
      await expect(loadPlugins(path.join(root, 'plugins'))).rejects.toThrow(
        'Plugin module must export a value',
      );
    });
  });
});

describe('loader argument validation', () => {
  it('rejects empty directory paths', async () => {
    await expect(loadRoutes('')).rejects.toThrow(TypeError);
    await expect(loadMiddleware('   ')).rejects.toThrow(TypeError);
    await expect(loadPlugins('')).rejects.toThrow(TypeError);
  });

  it('rejects non-string directory paths', async () => {
    const invalidDir = 42 as unknown as string;
    await expect(loadRoutes(invalidDir)).rejects.toThrow(TypeError);
    await expect(loadMiddleware(invalidDir)).rejects.toThrow(TypeError);
    await expect(loadPlugins(invalidDir)).rejects.toThrow(TypeError);
  });
});
