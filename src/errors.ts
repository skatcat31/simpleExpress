export interface LoaderErrorOptions {
  filePath?: string;
  cause?: unknown;
}

/**
 * Thrown when a convention directory or module cannot be loaded or is invalid.
 */
export class LoaderError extends Error {
  readonly filePath: string | undefined;

  constructor(message: string, options: LoaderErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LoaderError';
    this.filePath = options.filePath;
  }
}
