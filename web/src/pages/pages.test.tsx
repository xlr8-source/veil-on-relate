// The shared shell and the two G1b pages (Landing, Explore), rendered on the fixture backend. The server render is the first paint a visitor
// gets: it must already carry the footer (whose line says the data is fictional, RV29) and every fixed line. Data that arrives later is in landing.test.tsx and explore.test.tsx.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString, renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { createFixtureBackend } from '../backend/fixture';
import { BRAND_ON, CREDIT_TEXT, TRADEMARK_LINE } from '../brand';
import { ROUTES } from '../app/router';
import { NO_LOGO, needs } from '../testing/brandPresence';
import { WEB } from '../testing/contracts';
import { App } from '../app/shell';
import { linesOf, privacyLeaks, textOf, voiceViolations } from './testkit';
import { PUBLIC_REPO, REPO_URL } from './shared/config';
import { SourceLines, correctionsHref } from './shared/footer';
import { P } from './shared/strings';

// async: the Landing draws the hero through lazy(), which only the async renderer can wait for
const renderNow = (path: string) => renderToStringAsync(<App backend={createFixtureBackend()} path={path} />);
const PATHS: Record<string, string> = { landing: '/', explore: '/explore', insights: '/insights', how: '/how-it-works', about: '/about' };
const ALL = [...Object.values(PATHS), '/nope', '/?hero=off'];
const RENDERED = new Map(await Promise.all(ALL.map(async (p) => [p, await renderNow(p)] as const)));
const render = (path: string): string => RENDERED.get(path)!;

afterEach(() => vi.restoreAllMocks());

describe('the finished routes render on the fixture backend with no console error or warning', () => {
  for (const id of ['landing', 'explore', 'insights', 'how', 'about']) {
    it(id, async () => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const html = await renderNow(PATHS[id]!);
      expect(html).toContain(`data-route="${id}"`);
      expect(html).not.toContain('placeholder in the empty shell');
      expect(err).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  }
});

describe('the footer and fictional label are on every route', () => {
  for (const r of ROUTES) {
    it(`${r.id}: label, download link, credit, and no false source attribution`, () => {
      const html = render(PATHS[r.id]!);
      const text = textOf(html);
      expect(html).toContain('data-footer="data-label"');
      expect(text).toContain(P.data_label.short);
      expect(html).toContain('data-footer-link="about"');
      expect(text).toContain('About the data');
      // #953: the link opens the in-app About page, never the raw README.txt
      expect(html).toContain('href="#/about"');
      expect(html).not.toContain('README.txt');
      // #667: the credit is the Relate logo alone, linked to relatedb.ai and named "Relate by Neo4j"; never "powered by" words
      expect(html).toContain('href="https://relatedb.ai"');
      expect(html).toContain(BRAND_ON ? `aria-label="${CREDIT_TEXT}"` : `>${CREDIT_TEXT}</a>`);
      expect(text).not.toMatch(/powered by/i);
      if (BRAND_ON) expect(text).toContain(TRADEMARK_LINE!);
      else expect(text).not.toMatch(/trademark/i);
      expect(html).not.toContain('data-footer="source"');
      expect(html).not.toContain('data-footer="licence"');
    });
  }
  it('shows the tag or short label in each route first paint', () => {
    for (const id of Object.keys(PATHS)) expect(textOf(render(PATHS[id]!))).toContain(P.data_label.short);
    expect(textOf(render('/'))).toContain(P.data_label.tag);
    expect(textOf(render('/explore'))).toContain(P.data_label.tag);
  });
  it('a not-found page has the footer label too', () => expect(textOf(render('/nope'))).toContain(P.data_label.short));
});

describe('the corrections link is the private report link, and only when the repo is public', () => {
  it('the repo address is one config value (the public repository), and it is the repository the report link needs', () => {
    expect(REPO_URL).toBe('https://github.com/xlr8-source/veil-on-relate');
    expect(PUBLIC_REPO).toBe(REPO_URL);
  });
  it('null gives no link; a value gives the private advisory path from the contract and never a public issues link', () => {
    expect(correctionsHref(null)).toBeNull();
    const href = correctionsHref('https://example.test/o/r')!;
    expect(href).toBe(uiText.corrections_link.replace('{repo_url}', 'https://example.test/o/r'));
    expect(href).toContain('/security/advisories/new');
    expect(href).not.toMatch(/\/issues/);
  });
  it('the corrections line is drawn only with the report link: absent while there is no repository, present with a value (R4)', () => {
    const none = renderToString(<SourceLines repoUrl={null} />);
    expect(none).not.toContain('data-footer="corrections"');
    expect(textOf(none)).not.toContain(uiText.corrections_line);
    const some = renderToString(<SourceLines repoUrl="https://example.test/o/r" />);
    expect(some).toContain('data-footer="corrections"');
    expect(textOf(some)).toContain(uiText.corrections_line);
    expect(some).toContain(`href="${correctionsHref('https://example.test/o/r')}"`);
  });
  it('with the repository set the footer draws the private report link and no link to any public issues page', () => {
    for (const id of Object.keys(PATHS)) {
      const html = render(PATHS[id]!);
      expect(html).toContain('data-footer-link="report"');
      expect(html).not.toMatch(/href="[^"]*\/issues/);
    }
  });
});

describe('the data label comes from the copy contract', () => {
  it('pins each approved label and the public country attribution', () => {
    expect(uiText.data_label).toEqual(P.data_label);
    expect(uiText.data_label.tag).toBe('Fictional data');
    expect(uiText.data_label.short).toMatch(/^Fictional data:/);
    expect(uiText.data_label.long).toBe('Every company, person and holding here is invented. The world is built to mirror patterns found in public ownership registers: long chains, loops, offshore holders, nominee officers and formation agents. Any likeness to a real company or person is chance.');
  });
});

describe('the theme switch', () => {
  it('is a real named button and there is no user contrast toggle', () => {
    const html = render('/explore');
    expect(html).toMatch(/<button[^>]*data-control="theme"[^>]*aria-pressed="false"/);
    expect(html).not.toContain('data-control="contrast"');
  });

  it('sits in the menu the phone header folds', () => {
    const html = render('/explore');
    expect(html.indexOf('data-control="theme"')).toBeGreaterThan(html.indexOf('id="brand-menu"'));
  });
});

describe('Landing', () => {
  const html = render('/');
  const text = textOf(html);

  it('puts its own headline, sub line and ask control over the hero, which it draws through the contract (headline first, then the ask, then the field)', () => {
    expect(html).toContain('data-section="hero"');
    expect(html).toMatch(/<h1[^>]*>[^<]+<\/h1>/);
    expect(html.indexOf('<h1')).toBeLessThan(html.indexOf('data-ask="field"'));
    expect(html.indexOf('data-ask="field"')).toBeLessThan(html.indexOf('data-hero='));
    expect(html.slice(html.indexOf('data-section="hero"'), html.indexOf('data-section="how"'))).toContain('data-hero=');
    // S7: the first paint is the fixture door, so the empty field names a company the demo holds
    expect(html).toContain(`placeholder="Try: Who controls Eddy Park Health Ltd?"`); // FX0c: a demo-world company that answers
  });

  it('the ask control is the hero\'s own (RV1): not the chat input, no dock plate, no mic of its own', () => {
    expect(html).toContain('data-ask="field"');
    expect(html).not.toContain('data-input-style');
    expect(html).not.toMatch(/class="[^"]*\bask-(dock|box)\b/);
    expect(html).not.toContain('data-chat="mic"');
  });

  it('has the hero, How Relate answers, the pair before "Talk to VEIL", the credits section and the stack, in that order', () => {
    const order = ['data-section="hero"', 'data-section="how"', 'data-section="pair"', 'data-control="talk"', 'data-section="credits"', 'class="landing-stack-title"'];
    const at = order.map((o) => html.indexOf(o));
    expect(at.every((n) => n >= 0), order.join(' ')).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('there is no table anywhere on the page and no price, waitlist or buy control', () => {
    expect(html).not.toMatch(/<table/);
    expect(text).not.toMatch(/\b(price|pricing|waitlist|buy|purchase|subscribe|checkout|upgrade|sign[ -]?up)\b/i);
    expect(html).not.toMatch(/type="password"|type="email"/);
  });

  it('credits Relate by Neo4j, then Neo4j, then the stack as a wall with its licences and the trademark line under it', (ctx) => {
    needs(ctx, NO_LOGO);
    const raw = html.slice(html.indexOf('data-section="credits"'));
    const section = textOf(raw);
    expect(section).toContain('Relate by Neo4j');
    expect(section.indexOf('Relate by Neo4j')).toBeLessThan(section.indexOf('Neo4j The company'));
    // top tier: the one official lockup, as a light and a dark image (RV-R1: never inline), before the Neo4j tile and the stack
    const first = raw.indexOf('relate-lockup-light.svg');
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(raw.indexOf('data-credit="neo4j"'));
    expect(first).toBeLessThan(raw.indexOf('data-wall="page"'));
    expect(raw).toMatch(/data-credit="relate"[\s\S]*data-lockup="relate"[^>]*><span[^>]*relate-lockup-light\.svg[^>]*data-relate-logo/);
    expect(raw).not.toContain('M441.531 280.458');
    // owner #995 (OWNER-1002): the Neo4j tile carries the official logo as one image in the mark slot (an asset address, no data URI), the name in words under it
    const tile = raw.slice(raw.indexOf('data-credit="neo4j"'), raw.indexOf('data-wall="page"'));
    expect(tile).not.toMatch(/data:image/);
    expect(tile.match(/<img/g)?.length).toBe(1);
    expect(tile).toMatch(/data-slot="neo4j-mark"[\s\S]*<img[^>]*neo4j-logo/);
    expect(tile).toMatch(/Neo4j<\/a>/);
    for (const pkg of ['preact', 'sigma', 'graphology', 'd3-force', 'typescript', 'vite', 'vitest', 'python', 'pytest']) expect(raw).toContain(`data-stack="${pkg}"`);
    expect(raw).not.toContain('data-stack="@relate/relate-wasm"'); // RV14: credited above with the big logos, not a tile
    for (const name of ['Preact', 'sigma.js', 'graphology', 'd3-force', 'TypeScript', 'Python']) expect(section).toContain(name);
    expect(section).not.toMatch(/\bReact\b/);
    expect(section).toMatch(/MIT/);
    expect(section).toContain('Logos are trademarks of their owners. Used to credit the tools VEIL is built with.');
  });

  it('the repo link is drawn, now the repo address is a repository', () => {
    expect(html).toContain('data-link="repo"');
  });

  it('every visible line follows the voice guide, the page text includes no UK register id or path, and no exact share is shown', () => {
    // the contract's own sentences (the data notice, the corrections line) are checked by tests/test_voice.py; the page's own words are checked here
    const own = linesOf(html).filter((l) => !uiText.data_notice.includes(l) && l !== uiText.corrections_line);
    expect(own.length).toBeGreaterThan(20);
    for (const l of own) expect(voiceViolations(l), l).toEqual([]);
    expect(privacyLeaks({ page: text })).toEqual([]);
    expect(text).not.toMatch(/\d\s?%/);
  });

  it('the real hero is in the server render as its still, with or without #/?hero=off (Q3 seam; landing.test.tsx pins live=false)', () => {
    expect(html).toContain('data-hero="still"');
    expect(html).toContain('hh-still');
    const off = render('/?hero=off');
    expect(off).toContain('data-hero="still"');
    expect(off).toContain('data-section="hero"');
    expect(off).toContain('data-ask="field"');
  });
});

describe('Explore, the server render', () => {
  const html = render('/explore');
  it('has the graph, the chat panel and the toggle that collapses it', () => {
    expect(html).toContain('data-testid="graph-panel"');
    expect(html).toContain('data-chat="panel"');
    expect(html).toMatch(/<button[^>]*data-control="chat-toggle"[^>]*aria-expanded="true"/);
  });
  it('shows the mic note text is not drawn here: no speech engine on the server, so the panel is typing only', () => {
    expect(html).not.toContain('data-chat="mic"');
  });
  it('G16: the allowance meter and "N of 50 today" are absent (no real count exists yet)', () => {
    expect(html).not.toContain('data-chat="allowance"');
    expect(html).not.toContain('data-chat="meter"');
    expect(textOf(html)).not.toMatch(/\d+ of 50 today/);
  });
  it('the page text has no birth, title or middle-name field and no UK register id', () => {
    expect(privacyLeaks({ page: textOf(html) })).toEqual([]);
    expect(html).not.toMatch(/date of birth|born in|middle name/i);
  });
});

describe('the voice checker the page tests use', () => {
  it('catches a planted breach of each kind, and lets plain copy through', () => {
    expect(voiceViolations(`A ${'pow' + 'erful'} tool.`)).not.toEqual([]);
    expect(voiceViolations('Great news!')).not.toEqual([]);
    expect(voiceViolations(`Two words ${'—'} one dash.`)).not.toEqual([]);
    expect(voiceViolations('Buy it now.')).not.toEqual([]);
    expect(voiceViolations('a b c d e f g h i j k l m n o p q r s t u')).not.toEqual([]);
    expect(voiceViolations('How it is powered by Relate')).toEqual([]);
  });
});
