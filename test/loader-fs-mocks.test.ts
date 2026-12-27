import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fsMocks = vi.hoisted(() => ({
  readdir: vi.fn(),
  stat: vi.fn(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readdir: fsMocks.readdir,
    stat: fsMocks.stat,
  };
});

import { LoaderError, loadRoutes } from '../src/index.js';

async function captureError(run: () => Promise<unknown>): Promise<LoaderError> {
  const error: unknown = await run().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(LoaderError);
  if (!(error instanceof LoaderError)) {
    throw new Error('Expected a LoaderError');
  }
  return error;
}

describe('loader filesystem error branches', () => {
  beforeEach(() => {
    fsMocks.readdir.mockReset();
    fsMocks.stat.mockReset();
  });

  it('wraps a non-object readdir rejection', async () => {
    fsMocks.readdir.mockRejectedValue('nope');
    const error = await captureError(() => loadRoutes('/virtual'));
    expect(error.message).toContain('Failed to read convention directory');
    expect(error.filePath).toBe('/virtual');
  });

  it('wraps a null readdir rejection', async () => {
    fsMocks.readdir.mockRejectedValue(null);
    const error = await captureError(() => loadRoutes('/virtual'));
    expect(error.message).toContain('Failed to read convention directory');
    expect(error.filePath).toBe('/virtual');
  });

  it('wraps a readdir Error without a code', async () => {
    fsMocks.readdir.mockRejectedValue(new Error('no code'));
    const error = await captureError(() => loadRoutes('/virtual'));
    expect(error.message).toContain('Failed to read convention directory');
    expect(error.filePath).toBe('/virtual');
  });

  it('wraps a readdir error with a non-string code', async () => {
    fsMocks.readdir.mockRejectedValue({ code: 42 });
    const error = await captureError(() => loadRoutes('/virtual'));
    expect(error.message).toContain('Failed to read convention directory');
    expect(error.filePath).toBe('/virtual');
  });

  it('wraps a stat rejection for a convention entry', async () => {
    fsMocks.readdir.mockResolvedValue(['entry.js']);
    fsMocks.stat.mockRejectedValue(new Error('stat failed'));
    const error = await captureError(() => loadRoutes('/virtual'));
    expect(error.message).toContain('Failed to inspect convention entry');
    expect(error.filePath).toBe(path.join('/virtual', 'entry.js'));
  });

  it('ignores entries that are neither files nor directories', async () => {
    fsMocks.readdir.mockResolvedValue(['special']);
    fsMocks.stat.mockResolvedValue({
      isDirectory: () => false,
      isFile: () => false,
    });

    await expect(loadRoutes('/virtual')).resolves.toEqual([]);
  });
});
