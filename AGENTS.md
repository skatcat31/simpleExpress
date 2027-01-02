# AGENTS.md

Guidance for coding agents working in this repository.

## Project summary

`simpleexpress` is a small, convention-based loader for Express 5 applications. Instead
of requiring a user to wire up every router, middleware function, and helper plugin by
hand, it scans a project directory for conventional folders (`routes/`, `middleware/`,
`plugins/`) and mounts what it finds. A user should only have to think about the
middleware and plugins their app needs.

The project is written in TypeScript and ships as a dual ESM/CJS package with declarations
for both entry points. The public API is intentionally small and has no side effects: it
loads conventions and returns an Express app; the caller starts the server.

## Tooling and commands

- **Language:** TypeScript, strict mode (`module: NodeNext`).
- **Build:** `tsup` emits ESM (`dist/index.js`), CJS (`dist/index.cjs`), and matching
  declarations (`dist/index.d.ts`, `dist/index.d.cts`).
- **Tests:** Vitest with V8 coverage via `@vitest/coverage-v8` (version matched to Vitest).
- **Lint/format:** ESLint (flat config, typed rules) + Prettier.
- **Package manager:** npm. Do not introduce another package manager.
- **Runtime:** Node.js 20 or newer; Express 5.

```sh
npm run build         # build ESM, CJS, and declaration files
npm run typecheck     # tsc --noEmit
npm test              # builds via pretest, then runs Vitest
npm run test:coverage # builds via pretest:coverage, runs Vitest with 100% thresholds
npm run lint          # eslint .
npm run format        # prettier --write .
npm run format:check  # prettier --check .
```

## Architecture and public API

Keep the core small and convention-driven. The public API is exported from `src/index.ts`:

```ts
createApp<Plugins extends object = PluginRegistry>(
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;

createApp<Plugins extends object = PluginRegistry>(
  app: Express | Promise<Express>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressApp<Plugins>>;

createApp<Plugins extends object = PluginRegistry>(
  router: Router | Promise<Router>,
  rootDir: string,
  options?: CreateAppOptions,
): Promise<SimpleExpressRouter<Plugins>>;

loadRoutes(dir: string): Promise<RouteModule[]>;
loadMiddleware(dir: string): Promise<MiddlewareModule[]>;
loadPlugins(dir: string): Promise<PluginRegistry>;

class LoaderError extends Error {
  readonly filePath: string | undefined;
  readonly cause: unknown;
}
```

```ts
interface RouteModule {
  path: string;
  router: Router | Express;
}

interface MiddlewareModule {
  before?: boolean;
  after?: boolean;
  middleware: RequestHandler;
}

interface CreateAppOptions {
  routesDir?: string;
  middlewareDir?: string;
  pluginsDir?: string;
}

interface PluginRegistry {
  [name: string]: unknown;
}

type SimpleExpressApp<Plugins extends object = PluginRegistry> = Express & {
  locals: Express.Locals & { plugins: Plugins };
};

interface SimpleExpressRouter<Plugins extends object = PluginRegistry> extends Router {
  /** Phantom marker for the host app's plugin shape. Never present at runtime. */
  readonly [simpleExpressPlugins]?: Plugins;
}
```

Conventions and invariants:

- **`routes/`** — modules export `{ path, router }`. `router` is an Express Router or
  sub-app, or a promise resolving to one (the loader awaits it; the `RouteModule` type
  stays concrete). The `handler` alias has been removed.
- **`middleware/`** — modules export `{ before?, after?, middleware }`. At least one of
  `before` or `after` must be `true`.
- **`plugins/`** — modules default-export a value (normally a function) stored in
  `app.locals.plugins` under a camelCased name derived from the file or folder name.
  Empty names, collisions, and `undefined` exports are errors.
- Missing convention folders are allowed and load nothing.
- Convention entries are `.js`, `.cjs`, or `.mjs` files, or directories containing an
  `index.js`, `index.cjs`, or `index.mjs`. Dotfiles and unsupported extensions are
  ignored. TypeScript convention files are not executed at runtime.
- Entries are sorted by filename in code-unit order so loading and mounting are
  deterministic. Do not rely on raw filesystem order.
- Loading is async and uses dynamic `import()` so both ESM and CJS convention modules
  work. ESM modules may use top-level await; the loader waits for it.
- `createApp` only builds the app: it disables `x-powered-by` and mounts middleware
  (`before`), routes, then middleware (`after`). It must not listen on a port, read TLS
  files, log a banner, or read `package.json` arguments. No yargs/CLI auto-start.
- **Target mode** — `createApp(target, rootDir, options?)` mounts conventions onto an
  existing app, Router, or a promise of either, and resolves to the same instance. App
  targets get full semantics (plugins, `x-powered-by`); Router targets load routes and
  middleware only and ignore `pluginsDir` and any stray `plugins/` folder. Detection is
  by runtime markers on the resolved value (`locals`/`set` → app, `use` without them →
  router); anything else throws `TypeError`. Keep the app overload before the router
  overload: `Express` is assignable to `Router`, the reverse is not.
- Promise targets and promise routers make chaining possible without `async`/`await`
  (CommonJS). Callers must chain the final step (`listen`, an outer mount) onto the
  promise the last `createApp` call returns; dropping an intermediate promise races
  request handling against convention loading. Documented in the README; no cycle
  detection for self-referencing domain folders.
- Invalid input and convention modules fail fast with `LoaderError` (including `filePath`
  and `cause`) or `TypeError` for invalid arguments. Never silently swallow load errors.
- Per-app plugin types are supplied through the `createApp<Plugins>()` generic and
  returned as `SimpleExpressApp<Plugins>` (string and app targets) or
  `SimpleExpressRouter<Plugins>` (router targets, a compile-time-only brand); each app or
  sub-app can use its own plugin shape without module augmentation collisions.
- `Express.Locals` is globally augmented with `plugins: PluginRegistry` for backwards
  compatibility with single-app projects. Keep this augmentation in `src/types.ts` and
  ensure it ships in the built declarations.

The package also distributes an Agent Skill: `skills/simpleexpress-domain-architecture/`
ships in the npm package (`files`), and `src/cli/install-skill.ts` — the
`simpleexpress-skill` bin — symlinks (or copies, with `--copy`) it into a consumer
project's `.agents/skills/` and `.claude/skills/` folders, or installs copies into the
user's `~/.agents/skills/` and `~/.claude/skills/` with `--global` (global installs
always copy: symlinks into `node_modules` or the npx cache break on package updates).
The CLI module performs its install on import (no export guard), relies on
`import.meta.url` (tsup `shims` keeps the CJS build working), emits no declarations,
and is covered by module-mock tests rather than real-filesystem fixtures.

## TypeScript rules

- Keep strict compiler options from `tsconfig.json` enabled: `strict`,
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `noFallthroughCasesInSwitch`, and `noUnusedLocals`/`noUnusedParameters`.
- Use `module: "NodeNext"`/`moduleResolution: "NodeNext"` with explicit `.js` extensions
  on relative imports so the same source works for ESM and CJS output.
- Use `import type` and `export type` for type-only imports/exports.
- Prefer `unknown` over `any`; narrow before use. If `any` is unavoidable, isolate it and
  comment why.
- Model loaded modules with explicit interfaces and validate unknown module exports at
  runtime rather than asserting types.
- Use module augmentation for `Express.Locals` instead of ad-hoc casts. Do not recommend
  augmenting `PluginRegistry` for multi-app projects; use `createApp<Plugins>()` instead.
- Shared source must not rely on CommonJS-only globals (`__dirname`, `require`). Use
  `node:path`, `node:url`, and `import.meta` where needed.
- The dual build must keep the `exports` map in `package.json` pointing at matching
  formats and declaration files. Do not ship a single `.d.ts` for both formats. Never
  commit `dist/`.

## Express and runtime practices

- Use the installed Express 5 types in public signatures; avoid hand-rolled structural
  copies of Express types.
- Keep side effects (listening, binding ports, reading TLS files, logging) out of
  loading and app-creation functions.
- Follow Express 5 path/type semantics; do not reintroduce Express 4-only assumptions.
- Mount `path` values are Express prefixes: `:params` there are consumed at the mount
  boundary and are not visible in a plain router's `req.params`. This is by-design
  Express behavior — do not add loader validation for it. Consumers opt in with
  `Router({ mergeParams: true })` or pass values down via `res.locals.params`
  (namespaced; never top-level `res.locals` keys, to avoid colliding with rendering
  values). Documented in the README and the bundled Agent Skill.
- Validate user-supplied options (directory strings, etc.) at the boundary and throw
  clear `TypeError`s.
- Wrap module load failures with context about which file/directory failed and preserve
  the original error as `cause`.

## Testing

- Use Vitest. Tests live in `test/` as `*.test.ts`; shared helpers live in
  `test/helpers.ts`.
- Most tests should build temporary fixture directories containing `routes/`,
  `middleware/`, and `plugins/` and assert loading behavior; always clean up fixtures
  even on failure (`withFixture`).
- Cover: empty/missing folders, valid loading, deterministic ordering, duplicate/empty
  camelCase names, invalid exports, plugin naming, extension and dotfile handling, ESM
  and CJS convention modules, top-level await, promise-router route modules, directory
  index entries, option validation, all three `createApp` forms (string, app target,
  router target — each also as a promise), target detection `TypeError`s, and built
  ESM/CJS exports.
- Do not open real network listeners in unit tests. Integration tests that need HTTP may
  bind to port `0` on `127.0.0.1` and must close the server in a `finally` block.
- Keep coverage at 100% statements, branches, functions, and lines. `vitest.config.ts`
  enforces this and includes `src/**/*.ts`, excluding the type-only `src/types.ts`.
- Use real temporary fixtures for normal loading and common filesystem failures (missing
  paths, ENOTDIR, broken symlinks, symlink loops). Use isolated module mocks only for
  defensive error-shape branches that are impractical to trigger with the real filesystem
  (see `test/loader-fs-mocks.test.ts`).
- The `simpleexpress-skill` CLI runs its side effect on import; `test/install-skill.test.ts`
  re-imports it per test with `vi.resetModules()` and mocked `node:fs/promises`,
  `process.exit`, and console functions. `test/exports.test.ts` guards the built bin's
  shebang.
- `test/skill-frontmatter.test.ts` keeps the bundled skill's YAML frontmatter parser-safe:
  the name matches the folder, the description is within the 1024-character limit, and
  plain scalars never contain `': '`, which strict YAML parsers reject.
- Add a regression test for every bug fix.

## Code style

- Prettier is authoritative for formatting; ESLint for correctness. Do not reformat
  unrelated files in the same change.
- Use `const` by default, `let` when reassignment is needed; avoid `var`.
- Prefer small, named functions and explicit return types on exported functions.
- Use descriptive names; keep existing casing conventions (`Express`, `LoaderError`,
  `createApp`, `loadRoutes`, `PluginRegistry`).
- Keep comments explaining _why_, not _what_. Preserve useful JSDoc on public types and
  exported functions.

## Working agreements for agents

- Keep changes scoped to the requested task. Do not redesign the public API without
  calling it out and updating docs/tests together.
- Every commit you create or amend must disclose AI assistance with a `Co-Authored-By`
  trailer — see "Commit attribution (AI coders)" below.
- Before finishing, run typecheck, lint, format check, tests, and coverage; report
  anything that could not be run.
- Update `README.md` and this file whenever conventions, folders, or the public API
  change.
- Do not commit `dist/`, coverage output, or `node_modules/`.

## Commit attribution (AI coders)

AI-assisted commits must be attributed in the message with a `Co-Authored-By` trailer
identifying the tool that did the work. The trailer's email must be one valid for that
tool's own convention — never borrowed from another tool:

- OpenCode: `Co-Authored-By: OpenCode (<model>, <provider>) <noreply@opencode.ai>`
- Claude Code: `Co-Authored-By: Claude <noreply@anthropic.com>`
- GitHub Copilot: `Co-Authored-By: Copilot <175728472+Copilot@users.noreply.github.com>`
- Other harnesses/agents: use their documented trailer convention; if you can't find
  one, ask rather than guess.

Keep the model/provider detail where the tool's convention supports it so attribution
stays precise.

- Do not claim human authorship for AI-generated work, and do not invent
  `Co-Authored-By` trailers for work an AI did not do.

Signing is optional: the owner's global git config SSH-signs commits
(`commit.gpgsign=true`) and GitHub shows them Verified, but an unsigned commit is not
broken and signing must never block or complicate one. Never disable or override the
global signing config. Bot-generated commits (Dependabot, CI) are exempt — their bot
identity is the attribution.
