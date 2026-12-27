import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CreateAppOptions, LoaderError, createApp } from '../src/index.js';
import { requestApp, withFixture } from './helpers.js';

describe('createApp', () => {
  it('mounts middleware before and after routes in deterministic order and loads plugins', async () => {
    await withFixture(
      {
        'middleware/20-second.cjs': `
          module.exports = {
            before: true,
            middleware: (req, _res, next) => {
              (req.order ||= []).push('before-20');
              next();
            },
          };
        `,
        'middleware/10-first.cjs': `
          module.exports = {
            before: true,
            middleware: (req, _res, next) => {
              (req.order ||= []).push('before-10');
              next();
            },
          };
        `,
        'middleware/30-after.cjs': `
          module.exports = {
            after: true,
            middleware: (req, res) => {
              req.order.push('after-30');
              res.json({ order: req.order });
            },
          };
        `,
        'routes/10-route.cjs': `
          module.exports = {
            path: '/hello',
            router: (req, _res, next) => {
              req.order.push('route');
              next();
            },
          };
        `,
        'plugins/greeter.cjs': `module.exports = (name) => 'hello ' + name;`,
      },
      async (root) => {
        const app = await createApp(root);

        expect(app.disabled('x-powered-by')).toBe(true);
        expect(app.locals.plugins).toHaveProperty('greeter');
        expect(typeof app.locals.plugins.greeter).toBe('function');

        const response = await requestApp(app, '/hello');
        expect(response.status).toBe(200);
        expect(response.headers.get('x-powered-by')).toBeNull();
        expect(response.text).toBe(
          JSON.stringify({ order: ['before-10', 'before-20', 'route', 'after-30'] }),
        );
      },
    );
  });

  it('supports relative directory overrides', async () => {
    await withFixture(
      {
        'custom/routes/hello.cjs': `
          module.exports = { path: '/custom', router: (_req, res) => res.send('custom') };
        `,
        'custom/middleware/add-header.cjs': `
          module.exports = {
            before: true,
            middleware: (_req, res, next) => {
              res.setHeader('x-custom', 'yes');
              next();
            },
          };
        `,
        'custom/plugins/answer.cjs': `module.exports = 42;`,
      },
      async (root) => {
        const app = await createApp(root, {
          routesDir: 'custom/routes',
          middlewareDir: 'custom/middleware',
          pluginsDir: 'custom/plugins',
        });

        expect(app.locals.plugins.answer).toBe(42);
        const response = await requestApp(app, '/custom');
        expect(response.status).toBe(200);
        expect(response.text).toBe('custom');
        expect(response.headers.get('x-custom')).toBe('yes');
      },
    );
  });

  it('supports an absolute directory override', async () => {
    await withFixture(
      {
        'elsewhere/routes/hello.cjs': `
          module.exports = { path: '/absolute', router: (_req, res) => res.send('absolute') };
        `,
      },
      async (root) => {
        const app = await createApp(root, {
          routesDir: path.join(root, 'elsewhere/routes'),
        });

        const response = await requestApp(app, '/absolute');
        expect(response.status).toBe(200);
        expect(response.text).toBe('absolute');
      },
    );
  });

  it('creates an app when convention folders are missing', async () => {
    await withFixture({}, async (root) => {
      const app = await createApp(root);

      expect(app.locals.plugins).toEqual({});
      const response = await requestApp(app, '/missing');
      expect(response.status).toBe(404);
    });
  });

  it('surfaces loader errors from convention modules', async () => {
    await withFixture({ 'routes/bad.cjs': `module.exports = { path: '/bad' };` }, async (root) => {
      await expect(createApp(root)).rejects.toBeInstanceOf(LoaderError);
    });
  });

  it('validates rootDir and options', async () => {
    await withFixture({}, async (root) => {
      await expect(createApp('')).rejects.toThrow(TypeError);
      await expect(createApp('   ')).rejects.toThrow(TypeError);
      await expect(createApp(42 as unknown as string)).rejects.toThrow(TypeError);

      await expect(createApp(root, null as unknown as CreateAppOptions)).rejects.toThrow(TypeError);
      await expect(createApp(root, [] as unknown as CreateAppOptions)).rejects.toThrow(TypeError);
      await expect(createApp(root, 'nope' as unknown as CreateAppOptions)).rejects.toThrow(
        TypeError,
      );

      await expect(createApp(root, { routesDir: ' ' })).rejects.toThrow(TypeError);
      await expect(createApp(root, { middlewareDir: '' })).rejects.toThrow(TypeError);
      await expect(createApp(root, { pluginsDir: '  ' })).rejects.toThrow(TypeError);
      await expect(createApp(root, { routesDir: 42 as unknown as string })).rejects.toThrow(
        TypeError,
      );
    });
  });
});
