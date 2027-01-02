import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillDir = path.join(repoRoot, 'skills', 'simpleexpress-domain-architecture');

async function frontmatterLines(): Promise<string[]> {
  const contents = await readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n/.exec(contents);
  if (!match?.[1]) {
    throw new Error('SKILL.md is missing YAML frontmatter');
  }
  return match[1].split('\n');
}

function frontmatterValue(lines: string[], key: string): string {
  const line = lines.find((entry) => entry.startsWith(`${key}: `));
  if (line === undefined) {
    throw new Error(`SKILL.md frontmatter is missing ${key}`);
  }
  return line.slice(key.length + 2);
}

describe('Agent Skill frontmatter', () => {
  it('declares a name matching the skill folder', async () => {
    const lines = await frontmatterLines();
    expect(frontmatterValue(lines, 'name')).toBe('simpleexpress-domain-architecture');
  });

  it('declares a description within the 1024-character limit', async () => {
    const lines = await frontmatterLines();
    const value = frontmatterValue(lines, 'description');
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    const description = quoted?.[2] ?? value;
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it('keeps frontmatter scalars parseable by strict YAML parsers', async () => {
    const lines = await frontmatterLines();
    for (const line of lines) {
      const match = /^([A-Za-z-]+): (.*)$/.exec(line);
      expect(match, `unparseable frontmatter line: ${line}`).not.toBeNull();
      const value = match?.[2] ?? '';
      if (value.startsWith('"') || value.startsWith("'")) {
        // Quoted scalars may contain ': '; just ensure the quoting is well-formed.
        expect(/^(['"])([\s\S]*)\1$/.test(value), `malformed quoted scalar: ${line}`).toBe(true);
      } else {
        // A colon-space in a plain scalar reads as a nested mapping and makes
        // strict YAML parsers reject the whole document.
        expect(value.includes(': '), `plain scalar contains ': ': ${line}`).toBe(false);
      }
    }
  });
});
