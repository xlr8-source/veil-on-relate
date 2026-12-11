// The Q3 seam at the App level: the shell turns the address `#/?hero=off` into live=false for the hero, and `#/` into live=true. The hero
// module is mocked to record its props, because the real hero draws the same still on the server either way, so a markup check cannot tell the
// two apart. Mutation check: with `hero={true}` in shell.tsx the first test fails.
import { h } from 'preact';
import { renderToStringAsync } from 'preact-render-to-string';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';

const heroProps: Record<string, unknown>[] = [];
vi.mock('../home-hero', () => ({
  HomeHero: (p: Record<string, unknown>) => { heroProps.push(p); return h('div', { 'data-hero': 'stub' }); },
}));

const { App } = await import('./shell');

beforeEach(() => { heroProps.length = 0; });
const draw = (path: string) => renderToStringAsync(h(App, { backend: createFixtureBackend(), path }));

describe('the hero switch through the App (Q3)', () => {
  it('#/?hero=off gives the hero live=false', async () => {
    const html = await draw('/?hero=off');
    expect(html).toContain('data-hero="stub"');
    expect(heroProps.length).toBeGreaterThan(0);
    for (const p of heroProps) expect(p['live']).toBe(false);
  });
  it('#/ gives the hero live=true', async () => {
    const html = await draw('/');
    expect(html).toContain('data-hero="stub"');
    expect(heroProps.length).toBeGreaterThan(0);
    for (const p of heroProps) expect(p['live']).toBe(true);
  });
});
