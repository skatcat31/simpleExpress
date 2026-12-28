import type { Express } from 'express';
import { describe, expectTypeOf, it } from 'vitest';
import { createApp } from '../src/index.js';
import type { PluginRegistry, SimpleExpressApp } from '../src/index.js';

interface MainPlugins {
  database: { kind: 'postgres' };
}

interface AdminPlugins {
  database: { kind: 'sqlite' };
  audit: { record(event: string): void };
}

describe('per-app plugin types', () => {
  it('types each createApp call with its own plugin shape', () => {
    expectTypeOf(createApp<MainPlugins>).returns.toEqualTypeOf<
      Promise<SimpleExpressApp<MainPlugins>>
    >();
    expectTypeOf(createApp<AdminPlugins>).returns.toEqualTypeOf<
      Promise<SimpleExpressApp<AdminPlugins>>
    >();
  });

  it('keeps plugin shapes with the same property name independent', () => {
    expectTypeOf<SimpleExpressApp<MainPlugins>['locals']['plugins']['database']>().toEqualTypeOf<
      MainPlugins['database']
    >();
    expectTypeOf<SimpleExpressApp<AdminPlugins>['locals']['plugins']['database']>().toEqualTypeOf<
      AdminPlugins['database']
    >();
    expectTypeOf<MainPlugins['database']>().not.toEqualTypeOf<AdminPlugins['database']>();
  });

  it('keeps the default app Express-compatible and typed as PluginRegistry', () => {
    expectTypeOf<SimpleExpressApp>().toMatchTypeOf<Express>();
    expectTypeOf<SimpleExpressApp['locals']['plugins']>().toEqualTypeOf<PluginRegistry>();
    expectTypeOf(createApp<PluginRegistry>).returns.toEqualTypeOf<Promise<SimpleExpressApp>>();
  });
});
