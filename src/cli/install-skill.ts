#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_NAME = 'simpleexpress-domain-architecture';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolves from dist/cli/install-skill.js -> package root/skills/simpleexpress-domain-architecture
const sourceDir = path.resolve(__dirname, '../../skills', SKILL_NAME);

const args = new Set(process.argv.slice(2));

if (args.has('--help') || args.has('-h')) {
  console.log(`Usage: npx simpleexpress-skill [options]

Installs the ${SKILL_NAME} Agent Skill into .agents/skills/ and .claude/skills/.

Options:
  --copy       Copy files instead of creating symlinks
  --global     Install into ~/.agents/skills/ and ~/.claude/skills/ for every
               project; always copies, since symlinks into node_modules or the
               npx cache break when the package changes
  -h, --help   Show this help message
`);
  process.exit(0);
}

const isGlobal = args.has('--global');
// Global installs must be self-contained: a symlink into node_modules or the
// npx cache breaks as soon as the package is updated, pruned, or reinstalled.
const useCopy = args.has('--copy') || isGlobal;
const baseDir = isGlobal ? os.homedir() : process.cwd();
const targets = [
  path.join(baseDir, '.agents', 'skills', SKILL_NAME),
  path.join(baseDir, '.claude', 'skills', SKILL_NAME),
];

async function installSkill(): Promise<void> {
  for (const targetDir of targets) {
    await fs.mkdir(path.dirname(targetDir), { recursive: true });
    await fs.rm(targetDir, { recursive: true, force: true });

    if (useCopy) {
      await fs.cp(sourceDir, targetDir, { recursive: true });
    } else {
      const relativeSource = path.relative(path.dirname(targetDir), sourceDir);
      await fs.symlink(relativeSource, targetDir, 'dir');
    }

    const relTarget = path.relative(baseDir, targetDir);
    console.log(`${useCopy ? 'Copied' : 'Linked'} ${SKILL_NAME} -> ${relTarget}`);
  }
}

installSkill().catch((err: unknown) => {
  console.error(`Failed to install ${SKILL_NAME}:`, err);
  process.exit(1);
});
