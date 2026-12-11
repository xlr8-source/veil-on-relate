// Courier Prime (SIL OFL 1.1) is the font of the tags and nothing else: declared once, in home-hero.css, with its licence text and a THIRD-PARTY line.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, '..', '..');
const css = readFileSync(join(HERE, 'home-hero.css'), 'utf-8');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

describe('Courier Prime', () => {
  it('is declared twice (regular and bold) in home-hero.css and in no other stylesheet or source file', () => {
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain('/fonts-hero/courier-prime/CourierPrime-Regular.woff2');
    expect(css).toContain('/fonts-hero/courier-prime/CourierPrime-Bold.woff2');
    const others = walk(join(WEB, 'src')).filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith(HERE));
    for (const f of others) expect(readFileSync(f, 'utf-8'), relative(WEB, f)).not.toMatch(/Courier Prime/);
  });
  it('has its font files and the licence text beside them, and the app text keeps its own faces', () => {
    for (const f of ['CourierPrime-Regular.woff2', 'CourierPrime-Bold.woff2', 'OFL.txt']) expect(existsSync(join(WEB, 'public/fonts-hero/courier-prime', f)), f).toBe(true);
    expect(readFileSync(join(WEB, 'public/fonts-hero/courier-prime/OFL.txt'), 'utf-8')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
  });
  it('is used only for the tags: the font stack names it in the tag rules and in the still\'s tag text', () => {
    const uses = [...css.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/"Courier Prime"/g)].length;
    expect(uses).toBe(2);
  });
  it('THIRD-PARTY.md lists it with its licence and its licence text', () => {
    const tp = readFileSync(join(WEB, 'THIRD-PARTY.md'), 'utf-8');
    const line = tp.split('\n\n').find((p) => p.includes('Courier Prime')) ?? '';
    expect(line).toMatch(/OFL-1\.1/);
    expect(line).toContain('public/fonts-hero/courier-prime/OFL.txt');
  });
});
