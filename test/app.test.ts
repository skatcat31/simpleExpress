import path from 'node:path';
import express from 'express';
import type { Express } from 'express';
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

describe('createApp with a target', () => {
  it('mounts full createApp semantics onto an existing app', async () => {
    await withFixture(
      {
        'middleware/10-first.cjs': `
          module.exports = {
            before: true,
            middleware: (req, _res, next) => {
              (req.order ||= []).push('before-10');
              next();
            },
          };
        `,
        'routes/hello.cjs': `
          module.exports = {
            path: '/hello',
            router: (req, _res, next) => {
              req.order.push('route');
              next();
            },
          };
        `,
        'middleware/30-last.cjs': `
          module.exports = {
            after: true,
            middleware: (req, res) => {
              req.order.push('after-30');
              res.json({ order: req.order });
            },
          };
        `,
        'plugins/greeter.cjs': `module.exports = (name) => 'hello ' + name;`,
      },
      async (root) => {
        const app = express();
        const result = await createApp<{ greeter: (name: string) => string }>(app, root);

        expect(result).toBe(app);
        expect(result.disabled('x-powered-by')).toBe(true);
        expect(result.locals.plugins.greeter('world')).toBe('hello world');

        const response = await requestApp(app, '/hello');
        expect(response.status).toBe(200);
        expect(response.headers.get('x-powered-by')).toBeNull();
        expect(response.text).toBe(JSON.stringify({ order: ['before-10', 'route', 'after-30'] }));
      },
    );
  });

  it('mounts routes and middleware onto a router, ignoring plugins', async () => {
    await withFixture(
      {
        'middleware/10-first.cjs': `
          module.exports = {
            before: true,
            middleware: (req, _res, next) => {
              (req.order ||= []).push('before-10');
              next();
            },
          };
        `,
        'routes/hello.cjs': `
          module.exports = {
            path: '/hello',
            router: (req, _res, next) => {
              req.order.push('route');
              next();
            },
          };
        `,
        'middleware/30-last.cjs': `
          module.exports = {
            after: true,
            middleware: (req, res) => {
              req.order.push('after-30');
              res.json({ order: req.order });
            },
          };
        `,
        'plugins/stray.cjs': `throw new Error('plugins must never load in router mode');`,
      },
      async (root) => {
        const router = express.Router();
        const result = await createApp(router, root, { pluginsDir: 'plugins' });

        expect(result).toBe(router);

        const host = express();
        host.use('/', result);
        const response = await requestApp(host, '/hello');
        expect(response.status).toBe(200);
        expect(response.text).toBe(JSON.stringify({ order: ['before-10', 'route', 'after-30'] }));
      },
    );
  });

  it('returns the same router when convention folders are missing', async () => {
    await withFixture({}, async (root) => {
      const router = express.Router();
      const result = await createApp(router, path.join(root, 'nothing-here'));
      expect(result).toBe(router);
    });
  });

  it('propagates loader errors from router-mode modules', async () => {
    await withFixture({ 'routes/bad.cjs': `module.exports = { path: '/bad' };` }, async (root) => {
      await expect(createApp(express.Router(), root)).rejects.toBeInstanceOf(LoaderError);
    });
  });

  it('mounts a domain whose route module exports a promise router', async () => {
    await withFixture(
      {
        'routes/promise.cjs': `
          module.exports = {
            path: '/p',
            router: Promise.resolve((req, res) => res.send('promise-route')),
          };
        `,
      },
      async (root) => {
        const host = express();
        const router = express.Router();
        await createApp(router, root);
        host.use('/', router);

        const response = await requestApp(host, '/p');
        expect(response.status).toBe(200);
        expect(response.text).toBe('promise-route');
      },
    );
  });

  it('supports top-level await in ESM convention modules', async () => {
    await withFixture(
      {
        'plugins/greeter.cjs': `module.exports = (name) => 'hi ' + name;`,
        'routes/users/index.mjs': `
          await new Promise((resolve) => setTimeout(resolve, 5));
          export default {
            path: '/users',
            router: (req, res) => res.json({ greeting: req.app.locals.plugins.greeter('team') }),
          };
        `,
      },
      async (root) => {
        const app = await createApp(root);
        const response = await requestApp(app, '/users');
        expect(response.status).toBe(200);
        expect(response.text).toBe(JSON.stringify({ greeting: 'hi team' }));
      },
    );
  });

  it('accepts a promise of an app', async () => {
    await withFixture(
      {
        'routes/hello.cjs': `module.exports = { path: '/hello', router: (_req, res) => res.send('promise-app') };`,
        'plugins/greeter.cjs': `module.exports = () => 'promised';`,
      },
      async (root) => {
        const app = await createApp<{ greeter: () => string }>(Promise.resolve(express()), root);

        expect(app.locals.plugins.greeter()).toBe('promised');
        expect(app.disabled('x-powered-by')).toBe(true);
        const response = await requestApp(app, '/hello');
        expect(response.text).toBe('promise-app');
      },
    );
  });

  it('accepts a promise of a router', async () => {
    await withFixture(
      {
        'routes/hello.cjs': `module.exports = { path: '/hello', router: (_req, res) => res.send('promise-router') };`,
      },
      async (root) => {
        const router = express.Router();
        const result = await createApp(Promise.resolve(router), root);

        expect(result).toBe(router);
        const host = express();
        host.use('/', result);
        const response = await requestApp(host, '/hello');
        expect(response.text).toBe('promise-router');
      },
    );
  });

  it('composes a host app and a domain router through promise targets', async () => {
    await withFixture(
      {
        'plugins/greeter.cjs': `module.exports = (name) => 'hello ' + name;`,
        'domain/middleware/10-before.cjs': `
          module.exports = {
            before: true,
            middleware: (req, _res, next) => {
              (req.order ||= []).push('domain-before');
              next();
            },
          };
        `,
        'domain/routes/00-route.cjs': `
          module.exports = {
            path: '/',
            router: (req, _res, next) => {
              req.order.push('domain-route');
              next();
            },
          };
        `,
        'domain/middleware/20-reply.cjs': `
          module.exports = {
            after: true,
            middleware: (req, res) => {
              req.order.push('domain-reply');
              res.json({
                order: req.order,
                greeting: req.app.locals.plugins.greeter('team'),
              });
            },
          };
        `,
      },
      async (root) => {
        const [app, users] = await Promise.all([
          createApp(root),
          createApp(express.Router(), path.join(root, 'domain')),
        ]);
        app.use('/users', users);

        const response = await requestApp(app, '/users');
        expect(response.status).toBe(200);
        expect(response.text).toBe(
          JSON.stringify({
            order: ['domain-before', 'domain-route', 'domain-reply'],
            greeting: 'hello team',
          }),
        );
      },
    );
  });

  it('rejects promises that resolve to values that are not apps or routers', async () => {
    await withFixture({}, async (root) => {
      await expect(createApp(Promise.resolve(42 as unknown as Express), root)).rejects.toThrow(
        TypeError,
      );
      await expect(createApp(Promise.resolve({} as unknown as Express), root)).rejects.toThrow(
        TypeError,
      );
    });
  });

  it('propagates a rejected target promise', async () => {
    await withFixture({}, async (root) => {
      const failure = new Error('target boom');
      await expect(createApp(Promise.reject(failure), root)).rejects.toBe(failure);
    });
  });

  it('rejects targets that are neither apps nor routers', async () => {
    await withFixture({}, async (root) => {
      await expect(createApp((() => {}) as unknown as Express, root)).rejects.toThrow(TypeError);
      await expect(createApp(null as unknown as Express, root)).rejects.toThrow(TypeError);
      await expect(createApp(42 as unknown as Express, root)).rejects.toThrow(TypeError);
      await expect(createApp({} as unknown as Express, root)).rejects.toThrow(TypeError);
    });
  });

  it('validates rootDir and options in target mode', async () => {
    await withFixture({}, async (root) => {
      const app = express();
      const router = express.Router();

      await expect(createApp(app, '')).rejects.toThrow(TypeError);
      await expect(createApp(router, '   ')).rejects.toThrow(TypeError);
      await expect(createApp(app, undefined as unknown as string)).rejects.toThrow(TypeError);

      await expect(createApp(app, root, null as unknown as CreateAppOptions)).rejects.toThrow(
        TypeError,
      );
      await expect(createApp(app, root, 'nope' as unknown as CreateAppOptions)).rejects.toThrow(
        TypeError,
      );

      await expect(createApp(router, root, { routesDir: ' ' })).rejects.toThrow(TypeError);
      await expect(
        createApp(router, root, { middlewareDir: 42 as unknown as string }),
      ).rejects.toThrow(TypeError);
      await expect(createApp(app, root, { pluginsDir: '' })).rejects.toThrow(TypeError);
    });
  });
});
