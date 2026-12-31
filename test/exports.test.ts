import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageName = 'simpleexpress';
const require = createRequire(import.meta.url);
const expectedExports = ['LoaderError', 'createApp', 'loadMiddleware', 'loadPlugins', 'loadRoutes'];

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('Expected a module namespace object');
  }
  return value as Record<string, unknown>;
}

describe('package exports', () => {
  it('exposes the same named exports from the ESM and CJS builds', async () => {
    const esm = asRecord(await import(packageName));
    const cjs = asRecord(require(packageName) as unknown);

    expect(Object.keys(esm).sort()).toEqual(expectedExports);
    expect(Object.keys(cjs).sort()).toEqual(expectedExports);
    for (const name of expectedExports) {
      expect(typeof esm[name]).toBe(typeof cjs[name]);
    }
  });

  it('ships declaration files for both entry points', async () => {
    await expect(access(path.join(packageRoot, 'dist/index.d.ts'))).resolves.toBeUndefined();
    await expect(access(path.join(packageRoot, 'dist/index.d.cts'))).resolves.toBeUndefined();
  });

  it('ships the skill installer binary with a shebang', async () => {
    const binPath = path.join(packageRoot, 'dist/cli/install-skill.js');
    await expect(access(binPath)).resolves.toBeUndefined();
    const contents = await readFile(binPath, 'utf8');
    expect(contents.startsWith('#!/usr/bin/env node')).toBe(true);
  });
});
