import { describe, expect, it } from 'vitest';
import { LoaderError } from '../src/index.js';

describe('LoaderError', () => {
  it('supports being constructed without options', () => {
    const error = new LoaderError('boom');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('LoaderError');
    expect(error.message).toBe('boom');
    expect(error.filePath).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });

  it('stores filePath and preserves the cause', () => {
    const cause = new Error('root cause');
    const error = new LoaderError('failed to load', { filePath: '/tmp/route.js', cause });

    expect(error.filePath).toBe('/tmp/route.js');
    expect(error.cause).toBe(cause);
  });
});
