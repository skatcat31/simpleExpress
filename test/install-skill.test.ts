import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const skillName = 'simpleexpress-domain-architecture';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillSource = path.join(repoRoot, 'skills', skillName);
const originalArgv = [...process.argv];

const fsMocks = vi.hoisted(() => ({
  cp: vi.fn(),
  mkdir: vi.fn(),
  rm: vi.fn(),
  symlink: vi.fn(),
}));

// The CLI default-imports node:fs/promises, so the mock provides both named
// exports and a default export.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const mockFs = {
    cp: fsMocks.cp,
    mkdir: fsMocks.mkdir,
    rm: fsMocks.rm,
    symlink: fsMocks.symlink,
  };
  return { ...actual, ...mockFs, default: mockFs };
});

function targetDirs(): string[] {
  return [
    path.join(process.cwd(), '.agents', 'skills', skillName),
    path.join(process.cwd(), '.claude', 'skills', skillName),
  ];
}

function globalTargetDirs(): string[] {
  return [
    path.join(os.homedir(), '.agents', 'skills', skillName),
    path.join(os.homedir(), '.claude', 'skills', skillName),
  ];
}

function stubIo() {
  return {
    exit: vi.spyOn(process, 'exit').mockImplementation(() => undefined as never),
    log: vi.spyOn(console, 'log').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}

// The CLI performs its install on import, so every test re-imports it fresh.
async function importInstaller(): Promise<void> {
  vi.resetModules();
  await import('../src/cli/install-skill.js');
}

describe('simpleexpress-skill installer CLI', () => {
  beforeEach(() => {
    fsMocks.cp.mockReset();
    fsMocks.mkdir.mockReset();
    fsMocks.rm.mockReset();
    fsMocks.symlink.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.argv = [...originalArgv];
  });

  it('prints usage and exits for --help', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js', '--help'];
    await importInstaller();
    expect(io.log).toHaveBeenCalledWith(expect.stringContaining('Usage: npx simpleexpress-skill'));
    expect(io.log).toHaveBeenCalledWith(expect.stringContaining('--global'));
    expect(io.exit).toHaveBeenCalledWith(0);
  });

  it('accepts -h as a help flag', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js', '-h'];
    await importInstaller();
    expect(io.log).toHaveBeenCalledWith(expect.stringContaining('Usage: npx simpleexpress-skill'));
    expect(io.exit).toHaveBeenCalledWith(0);
  });

  it('symlinks the skill into .agents/skills and .claude/skills by default', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js'];
    await importInstaller();
    expect(fsMocks.mkdir).toHaveBeenCalledTimes(2);
    expect(fsMocks.rm).toHaveBeenCalledTimes(2);
    expect(fsMocks.cp).not.toHaveBeenCalled();
    targetDirs().forEach((target, index) => {
      expect(fsMocks.symlink).toHaveBeenNthCalledWith(
        index + 1,
        path.relative(path.dirname(target), skillSource),
        target,
        'dir',
      );
      expect(io.log).toHaveBeenCalledWith(
        `Linked ${skillName} -> ${path.relative(process.cwd(), target)}`,
      );
    });
    expect(io.exit).not.toHaveBeenCalled();
  });

  it('copies the skill files with --copy', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js', '--copy'];
    await importInstaller();
    expect(fsMocks.symlink).not.toHaveBeenCalled();
    targetDirs().forEach((target) => {
      expect(fsMocks.cp).toHaveBeenCalledWith(skillSource, target, { recursive: true });
      expect(io.log).toHaveBeenCalledWith(
        `Copied ${skillName} -> ${path.relative(process.cwd(), target)}`,
      );
    });
    expect(io.exit).not.toHaveBeenCalled();
  });

  it('copies the skill into ~/.agents/skills and ~/.claude/skills with --global', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js', '--global'];
    await importInstaller();
    expect(fsMocks.symlink).not.toHaveBeenCalled();
    globalTargetDirs().forEach((target) => {
      expect(fsMocks.cp).toHaveBeenCalledWith(skillSource, target, { recursive: true });
      expect(io.log).toHaveBeenCalledWith(
        `Copied ${skillName} -> ${path.relative(os.homedir(), target)}`,
      );
    });
    expect(io.exit).not.toHaveBeenCalled();
  });

  it('reports failures and exits 1', async () => {
    const io = stubIo();
    process.argv = ['node', 'install-skill.js'];
    fsMocks.mkdir.mockRejectedValueOnce(new Error('EACCES: permission denied'));
    await importInstaller();
    expect(io.error).toHaveBeenCalledWith(`Failed to install ${skillName}:`, expect.any(Error));
    expect(io.exit).toHaveBeenCalledWith(1);
  });
});
