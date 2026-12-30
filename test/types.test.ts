import express from 'express';
import type { Express, Router } from 'express';
import { describe, expectTypeOf, it } from 'vitest';
import { createApp } from '../src/index.js';
import type { PluginRegistry, SimpleExpressApp, SimpleExpressRouter } from '../src/index.js';

interface MainPlugins {
  database: { kind: 'postgres' };
}

interface AdminPlugins {
  database: { kind: 'sqlite' };
  audit: { record(event: string): void };
}

// Calls against a missing directory load nothing and open no listeners, so the
// type tests can resolve the overloads without side effects.
const MISSING_DIR = '/simpleexpress-types-missing-dir';

describe('per-app plugin types', () => {
  it('types each createApp call with its own plugin shape', () => {
    expectTypeOf(createApp<MainPlugins>(MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressApp<MainPlugins>>
    >();
    expectTypeOf(createApp<AdminPlugins>(MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressApp<AdminPlugins>>
    >();
  });

  it('binds app and router targets to their return types', () => {
    expectTypeOf(createApp<MainPlugins>(express(), MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressApp<MainPlugins>>
    >();
    expectTypeOf(createApp<MainPlugins>(Promise.resolve(express()), MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressApp<MainPlugins>>
    >();
    expectTypeOf(createApp<MainPlugins>(express.Router(), MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressRouter<MainPlugins>>
    >();
    expectTypeOf(
      createApp<MainPlugins>(Promise.resolve(express.Router()), MISSING_DIR),
    ).toEqualTypeOf<Promise<SimpleExpressRouter<MainPlugins>>>();
  });

  it('keeps plugin shapes with the same property name independent', () => {
    expectTypeOf<SimpleExpressApp<MainPlugins>['locals']['plugins']['database']>().toEqualTypeOf<
      MainPlugins['database']
    >();
    expectTypeOf<SimpleExpressApp<AdminPlugins>['locals']['plugins']['database']>().toEqualTypeOf<
      AdminPlugins['database']
    >();
    expectTypeOf<MainPlugins['database']>().not.toEqualTypeOf<AdminPlugins['database']>();
    expectTypeOf<SimpleExpressRouter<MainPlugins>>().not.toEqualTypeOf<
      SimpleExpressRouter<AdminPlugins>
    >();
  });

  it('keeps the default forms Express-compatible and typed as PluginRegistry', () => {
    expectTypeOf<SimpleExpressApp>().toMatchTypeOf<Express>();
    expectTypeOf<SimpleExpressRouter>().toMatchTypeOf<Router>();
    expectTypeOf<SimpleExpressApp['locals']['plugins']>().toEqualTypeOf<PluginRegistry>();
    expectTypeOf(createApp<PluginRegistry>(MISSING_DIR)).toEqualTypeOf<Promise<SimpleExpressApp>>();
    expectTypeOf(createApp(express.Router(), MISSING_DIR)).toEqualTypeOf<
      Promise<SimpleExpressRouter>
    >();
  });
});
