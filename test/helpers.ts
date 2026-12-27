import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';

export type FixtureFiles = Record<string, string>;

export async function createFixture(files: FixtureFiles = {}): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'simpleexpress-'));
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = path.join(root, relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content, 'utf8');
  }
  return root;
}

export async function withFixture<T>(
  files: FixtureFiles,
  run: (root: string) => Promise<T>,
): Promise<T> {
  const root = await createFixture(files);
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export interface HttpResult {
  status: number;
  text: string;
  headers: Headers;
}

export async function requestApp(app: Express, requestPath: string): Promise<HttpResult> {
  const server = await new Promise<ReturnType<Express['listen']>>((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });

  try {
    const address = server.address() as AddressInfo | null;
    if (address === null) {
      throw new Error('Server did not bind an address');
    }
    const response = await fetch(`http://127.0.0.1:${address.port}${requestPath}`);
    return {
      status: response.status,
      text: await response.text(),
      headers: response.headers,
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error?: Error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }
}
