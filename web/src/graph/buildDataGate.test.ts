import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { REPO, WEB } from '../testing/contracts';

// The web data build runs the Python verify-public first and builds only on ok (S1-country review N1). Each case runs the real
// script as a subprocess, because the contract is its exit code, its message and the files it leaves behind.
const SCRIPT = join(WEB, 'scripts', 'build-data.mjs');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

function build(snapshot: string, out: string, env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, snapshot, out], { encoding: 'utf-8', env: { ...process.env, ...env } });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

// A copy of snapshots/tiny whose first person carries the given fields, with the manifest hash of Person.jsonl kept right so the
// only thing verify-public can object to is the value itself.
function tinyWith(fields: Record<string, string>): string {
  const dir = join(mkdtempSync(join(tmpdir(), 's1cweb-')), 'snap');
  cpSync(join(REPO, 'snapshots', 'tiny'), dir, { recursive: true });
  const file = join(dir, 'nodes', 'Person.jsonl');
  const lines = readFileSync(file, 'utf-8').split('\n').filter((l) => l !== '');
  lines[0] = JSON.stringify({ ...JSON.parse(lines[0]!), ...fields });
  const body = lines.join('\n') + '\n';
  writeFileSync(file, body);
  const mpath = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(mpath, 'utf-8'));
  for (const f of manifest.files) if (f.label === 'Person') f.sha256 = sha(body);
  writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n');
  return dir;
}

const outDir = () => join(mkdtempSync(join(tmpdir(), 's1cweb-out-')), 'data', 'tiny');
const files = (d: string) => (existsSync(d) ? readdirSync(d, { recursive: true }) : []);

describe('build-data is gated on verify-public', { timeout: 60_000 }, () => {
  it('a Person nationality off the closed list stops the build: non-zero, no file, names the field, never the value', () => {
    const out = outDir();
    const r = build(tinyWith({ nationality: 'Zorblandian' }), out);
    expect(r.code).not.toBe(0);
    expect(existsSync(out)).toBe(false);
    expect(files(out)).toEqual([]);
    expect(r.text).toContain('nationality');
    expect(r.text).not.toContain('Zorblandian');
  });

  it('a Person country_of_residence off the closed list stops the build the same way', () => {
    const out = outDir();
    const r = build(tinyWith({ nationality: 'British', country_of_residence: 'Zorbland' }), out);
    expect(r.code).not.toBe(0);
    expect(existsSync(out)).toBe(false);
    expect(r.text).toContain('country_of_residence');
    expect(r.text).not.toContain('Zorbland');
  });

  it('a listed nationality and residence build, and the person line carries them', () => {
    const out = outDir();
    const r = build(tinyWith({ nationality: 'British', country_of_residence: 'Jersey' }), out);
    expect(r.code).toBe(0);
    expect(readFileSync(join(out, 'graph.json'), 'utf-8')).toContain('British, lives in Jersey');
  });

  it('fails closed when the Python interpreter is missing: non-zero, no file, no fall back to building', () => {
    const out = outDir();
    const r = build(join(REPO, 'snapshots', 'tiny'), out, { UBOGRAPH_PYTHON: join(tmpdir(), 'no-such-python-here') });
    expect(r.code).not.toBe(0);
    expect(existsSync(out)).toBe(false);
    expect(r.text).toMatch(/verify-public could not run/);
  });

  it('fails closed when the interpreter runs but is not verify-public saying ok', () => {
    const out = outDir();
    const r = build(join(REPO, 'snapshots', 'tiny'), out, { UBOGRAPH_PYTHON: '/bin/true' });
    expect(r.code).not.toBe(0);
    expect(existsSync(out)).toBe(false);
  });

  it('the shipped demo is rebuilt byte for byte through the gate', () => {
    const out = outDir();
    // The shipped meta.json also carries the `download` descriptor that `make download` writes; the build keeps it when the output holds a meta.json of the same snapshot.
    mkdirSync(out, { recursive: true });
    copyFileSync(join(WEB, 'public', 'data', 'demo', 'meta.json'), join(out, 'meta.json'));
    const r = build(join(REPO, 'snapshots', 'demo'), out);
    expect(r.code).toBe(0);
    for (const name of ['graph.json', 'meta.json']) {
      expect(sha(readFileSync(join(out, name)))).toBe(sha(readFileSync(join(WEB, 'public', 'data', 'demo', name))));
    }
  });
});
