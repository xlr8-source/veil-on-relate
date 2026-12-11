// HOME-FIX-1127 (owner #696, #697): the Home page's Relate strip under the hero, the Your turn box and the credits lockup, pinned on the static render.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_LOGO, needs } from '../../testing/brandPresence';
import { WEB } from '../../testing/contracts';

const css = readFileSync(join(WEB, 'src', 'pages', 'landing', 'landing.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
async function home(): Promise<string> {
  const { App } = await import('../../app/shell');
  const { createFixtureBackend } = await import('../../backend/fixture');
  return renderToStringAsync(<App backend={createFixtureBackend()} path="/" />);
}
// owner #710: the lockup is a currentColor mask box (a span), not an <img>
const img = (html: string) => html.match(/<span[^>]*data-relate-logo[^>]*>/g) ?? [];

const slot = (html: string, credit: string) => new RegExp(`data-credit="${credit}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';

describe('HOME-FIX: the Home page', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('#696 the Relate strip sits between the hero and the ownership example: one unmodified lockup, no Neo4j logo in the hero, the strip or the example (OWNER-1002: it is in the credits)', async () => {
    const html = await home();
    const hero = html.indexOf('data-section="hero"');
    const strip = html.indexOf('data-section="relate-strip"');
    const how = html.indexOf('data-section="how"');
    expect(hero).toBeGreaterThan(-1);
    expect(strip).toBeGreaterThan(hero);
    expect(how).toBeGreaterThan(strip);
    const piece = /data-section="relate-strip"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(img(piece).length).toBe(1);
    expect(piece).toMatch(/relate-lockup-light\.svg/);
    expect(html.slice(0, html.indexOf('data-section="credits"'))).not.toMatch(/neo4j-logo/i);
  });

  it('#696 the strip logo is never taller than the VEIL mark', async () => {
    const { STRIP_LOGO_HEIGHT } = await import('./Landing');
    const { LOCKUP } = await import('./HeroLockup');
    expect(STRIP_LOGO_HEIGHT).toBeLessThan(LOCKUP.veil);
    expect(css, 'the size comes from --relate-h only: no second height rule for the strip logo').not.toMatch(/\.landing-strip-logo|\.landing-strip-lockup/);
    expect(img(/data-section="relate-strip"[\s\S]*?<\/div>/.exec(await home())?.[0] ?? '')[0]).toMatch(new RegExp(`--relate-h:\\s*${STRIP_LOGO_HEIGHT}px`));
  });

  it('#697 the credits carry the official Relate by Neo4j lockup, and (owner #995, OWNER-1002) the official Neo4j logo in the Neo4j box, both in a mark slot', async (ctx) => {
    needs(ctx, NO_LOGO);
    const html = await home();
    const relate = slot(html, 'relate');
    expect(img(relate).length).toBe(1);
    expect(relate).toMatch(/landing-t1-mark[^>]*>[\s\S]*data-relate-logo/);
    // the Neo4j box: one image, the unmodified file, in the same slot as the lockup, decorative (the link under it names it)
    const neo = slot(html, 'neo4j');
    const marks = neo.match(/<img[^>]*>/g) ?? [];
    expect(marks.length).toBe(1);
    expect(marks[0]).toMatch(/neo4j-logo[^"]*\.svg/);
    expect(marks[0]).toMatch(/\salt(=""|\s|\/|>)/); // the empty alt, which the static render may write without a value
    expect(marks[0]).not.toMatch(/alt="[^"]/);
    expect(neo).toMatch(/<span(?=[^>]*class="landing-t1-mark")(?=[^>]*data-slot="neo4j-mark")[^>]*>[\s\S]*<img[\s\S]*landing-t1-text/);
    expect(neo).toMatch(/Neo4j<\/a>/);
    // the whole page draws it exactly once
    expect((html.match(/neo4j-logo[^"]*\.svg/g) ?? []).length).toBe(1);
  });

  it('OWNER-1002: the Neo4j logo is drawn at the lockup\'s height (41 px), in its own proportions', async (ctx) => {
    needs(ctx, NO_LOGO);
    const html = await home();
    const lockup = /--relate-h:\s*(\d+)px/.exec(slot(html, 'relate'));
    const mark = /<img[^>]*>/.exec(slot(html, 'neo4j'))?.[0] ?? '';
    const w = Number(/width="(\d+)"/.exec(mark)?.[1]);
    const hgt = Number(/height="(\d+)"/.exec(mark)?.[1]);
    expect(lockup).not.toBeNull();
    expect(hgt).toBe(Number(lockup![1]));
    expect(Math.abs(w / hgt - 677.5 / 242.4)).toBeLessThan(0.02);
  });

  it('#696 Your turn keeps its look: the V beside Archie in the laptop pose, faint deco nodes, the Talk to VEIL button', async () => {
    const html = await home();
    const box = /class="landing-pair-in"[\s\S]*?data-control="talk"[\s\S]*?<\/a>/.exec(html)?.[0] ?? '';
    expect(box).toContain('data-deco="pair"');
    expect(box).toContain('data-deco="pair-tall"');
    expect(box).toContain('landing-pair-v');
    expect(box).toMatch(/<img[^>]*landing-pair-img[^>]*archie-relate-laptop\.webp|<img[^>]*archie-relate-laptop\.webp[^>]*landing-pair-img/);
    expect(box).toContain('Talk to VEIL');
    expect(box).toContain('Your turn');
  });
});
