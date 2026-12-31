import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'cli/install-skill': 'src/cli/install-skill.ts',
  },
  format: ['esm', 'cjs'],
  // The CLI reads import.meta.url; tsup shims it in the CJS build so both
  // formats work and esbuild stops warning about the empty import.meta.
  shims: true,
  dts: {
    entry: {
      index: 'src/index.ts',
    },
  },
  clean: true,
  sourcemap: true,
  target: 'node20',
  outExtension({ format }) {
    return { js: format === 'cjs' ? '.cjs' : '.js' };
  },
});
