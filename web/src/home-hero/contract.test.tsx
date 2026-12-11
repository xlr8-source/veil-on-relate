// The hero seam: what the Landing relies on (props, root, one named image, nothing focusable, no caption, no data prop) and the loader decision.
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import * as index from './index';
import { HomeHero, shouldStartLive, type HomeHeroProps } from './HomeHero';
import { HERO_NAME } from './strings';

const render = (props: HomeHeroProps = {}) => renderToString(<HomeHero {...props} />);
const rootTag = (html: string) => html.match(/^<[^>]*>/)![0];

describe('the contract', () => {
  it('exports HomeHero from the folder index, and nothing else the page needs', () => {
    expect(typeof index.HomeHero).toBe('function');
  });
  it('is one root element, in still state first, that names its state, with the class the page gave it and the box inline', () => {
    const root = rootTag(render({ className: 'landing-hero' }));
    expect(root).toContain('data-hero="still"');
    expect(root).toMatch(/class="[^"]*home-hero[^"]*landing-hero[^"]*"/);
    expect(root).toMatch(/aspect-ratio:\s*1366 \/ 620/);
    expect(root).not.toMatch(/100vh|100dvh|position:\s*fixed/);
    expect(root).not.toContain('role=');
  });
  it('takes no data and no children: the same markup whatever the page passes', () => {
    expect(render({ theme: 'light' })).toBe(render({ theme: 'light', live: true }));
  });
  it('an explicit theme is written on the root', () => {
    expect(rootTag(render({ theme: 'dark' }))).toContain('data-theme="dark"');
    expect(rootTag(render())).not.toContain('data-theme');
  });
  it('live false marks the root so the stylesheet shows the lit still (the page\'s hero=off seam)', () => {
    expect(rootTag(render({ live: false }))).toContain('data-live="off"');
    expect(rootTag(render({ live: true }))).toContain('data-live="on"');
  });
});

describe('accessibility', () => {
  const html = render();
  it('is one image with the accessible name of the whole picture', () => {
    expect(html.match(/role="img"/g)?.length).toBe(1);
    expect(html).toContain(`role="img" aria-label="${HERO_NAME}"`);
    expect(HERO_NAME).toBe('A network of linked companies, with one ownership chain traced to Person A');
  });
  it('holds nothing focusable or interactive: no link, button, input or tabindex, and every svg is hidden from a screen reader', () => {
    expect(html).not.toMatch(/<(a|button|input|select|textarea)\b/);
    expect(html).not.toContain('tabindex');
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? []) expect(svg).toContain('aria-hidden="true"');
  });
  it('carries no caption over or under the picture (RV2), no claim that AI or Relate runs anything', () => {
    expect(html).not.toMatch(/Illustrative company network|Invented companies/i);
    expect(html).not.toMatch(/\bAI\b|agent|Relate/);
  });
  it('the owner is "Person A" only, never a name (HERO-CHAIN)', () => {
    expect(html).not.toMatch(/Person [B-Z]\b/);
  });
  it('names its companies and the owner with invented names only', () => {
    for (const w of ['Company A Ltd', 'Holding B Ltd', 'Holding C Ltd', 'Holding D Ltd', 'Person A']) expect(html).toContain(w);
  });
});

describe('when the live engine starts', () => {
  it('starts only when live is on and the page is not in forced colours', () => {
    expect(shouldStartLive(true, false)).toBe(true);
    expect(shouldStartLive(false, false)).toBe(false);
    expect(shouldStartLive(true, true)).toBe(false);
  });
});
