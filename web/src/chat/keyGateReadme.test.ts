// OWNER-1015 (owner #1014, #1015): the no-key gate leads with one command to copy and points to README.md (section Keys). The gate may only print
// a step that works, so the README section must list the exact steps behind it, in order, and every command in them must exist in this repo.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { KEY_GATE } from './strings';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (...p: string[]) => readFileSync(join(REPO, ...p), 'utf8');
const readme = read('README.md');
/** The text of one `## <name>` section, up to the next `## ` heading. */
const section = (name: string): string => {
  const at = readme.indexOf(`\n## ${name}\n`);
  expect(at, `README.md has a "## ${name}" section`).toBeGreaterThan(-1);
  const from = at + 1;
  const next = readme.indexOf('\n## ', from + 4);
  return readme.slice(from, next === -1 ? undefined : next);
};
const keys = section('Keys');

// the steps README Keys prints, each one a command in a code fence, in the order a person runs them
const INSTALL = 'npm --prefix web ci';
const DOOR = KEY_GATE.command;
const PAGE = 'VITE_AGENT_URL=http://127.0.0.1:8787 npm --prefix web run dev -- --host 127.0.0.1';

describe('the gate and README Keys say the same thing (owner #1015)', () => {
  it('the gate names a README section that exists, as plain text: README.md, section Keys', () => {
    expect(KEY_GATE.selfPath).toBe('README.md');
    expect(KEY_GATE.selfAfter).toContain('(section Keys)');
    expect(keys.startsWith('## Keys\n')).toBe(true);
  });

  it('README Keys prints the gate\'s command word for word, in a code fence', () => {
    expect(KEY_GATE.command).toBe('ANTHROPIC_API_KEY=your-key make ai-dev');
    const fences = [...keys.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(fences.some((f) => f.split('\n').includes(KEY_GATE.command))).toBe(true);
  });

  it('README Keys lists every step from a fresh clone, in order: install, the door in one shell, the page in a second shell', () => {
    const at = [INSTALL, DOOR, PAGE].map((c) => keys.indexOf(c));
    for (const [i, c] of [INSTALL, DOOR, PAGE].entries()) expect(at[i], c).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(keys).toMatch(/second shell/i);
    // the gate says the same second step
    expect(`${KEY_GATE.selfBefore}`).toMatch(/second shell/);
  });

  it('every command exists here: the Makefile ai-dev target, the web dev script, npm ci with a lockfile', () => {
    expect(read('Makefile')).toMatch(/^ai-dev:/m);
    expect(read('Makefile')).toMatch(/ANTHROPIC_API_KEY=\.\.\. make ai-dev/);
    const pkg = JSON.parse(read('web', 'package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.dev).toBe('vite');
    expect(readme).toContain('Node.js 22.12 or newer');
    expect(() => readFileSync(join(REPO, 'web', 'package-lock.json'))).not.toThrow();
  });

  it('the page command points at the port the door binds', () => {
    expect(read('web', 'worker', 'dev.ts')).toContain('export const DEV_PORT = 8787;');
    expect(read('web', 'worker', 'dev.ts')).toContain("export const DEV_HOST = '127.0.0.1';");
    expect(PAGE).toContain('http://127.0.0.1:8787');
  });

  it('neither the gate nor README Keys holds anything that looks like a real key', () => {
    expect(keys).not.toMatch(/sk-ant/);
    for (const v of Object.values(KEY_GATE)) expect(String(v)).not.toMatch(/sk-ant/);
    expect(keys).not.toMatch(/—/);
  });
});
