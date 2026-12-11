import { renderToStringAsync } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { BRAND_LINE } from '../brand';
import { createFixtureBackend } from '../backend/fixture';
import { CASE_VERSION, encodeCase } from '../savecase/schema';
import { SIZE_STEPS } from '../graph/sizes';
import { ROUTES } from './router';
import { App } from './shell';

// async: the Landing draws the hero through lazy(), which only the async renderer waits for
const PATHS = ['/', '/explore', '/explore?mode=relate&subject=c%3AZZ000501', '/company/ZZ000501', '/company/a', '/insights', '/how-it-works', '/about', '/relate', '/nope'];
const RENDERED = new Map(await Promise.all(PATHS.map(async (p) => [p, await renderToStringAsync(<App backend={createFixtureBackend()} path={p} />)] as const)));
const render = (path: string): string => RENDERED.get(path)!;

describe('shell', () => {
  it('renders each of the five routes with its own marker, on the fixture backend', () => {
    const paths: Record<string, string> = {
      landing: '/',
      explore: '/explore',
      insights: '/insights',
      how: '/how-it-works',
      about: '/about',
    };
    for (const r of ROUTES) {
      const html = render(paths[r.id]!);
      expect(html, r.id).toContain(`data-route="${r.id}"`);
      expect(html, r.id).toContain('<main');
    }
  });

  // OWNER-1061: the company page is gone; its old address draws what Explore draws at the Trace address it is sent to (legacyCompany.ts), at once
  it('an old company-page address draws Explore with Trace on that company, the same page as its Trace address', () => {
    expect(render('/company/ZZ000501')).toBe(render('/explore?mode=relate&subject=c%3AZZ000501'));
    expect(render('/company/ZZ000501')).toContain('data-route="explore"');
    expect(render('/company/ZZ000501')).not.toContain('data-route="company"');
  });
  it('an old company-page address with no company number in it draws the Trace list, not a not-found page', async () => {
    const list = await renderToStringAsync(<App backend={createFixtureBackend()} path="/explore?mode=relate" />);
    expect(render('/company/a')).toBe(list);
    expect(render('/company/a')).not.toContain('data-route="notfound"');
  });
  it('says Company page nowhere', () => {
    for (const path of PATHS) expect(render(path), path).not.toMatch(/company page/i);
  });

  it('every page has the same five nav links in order and the brand line as the home link name', () => {
    for (const path of PATHS) {
      const html = render(path);
      const nav = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? '';
      const links = [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      expect(links, path).toEqual(['#/', '#/explore', '#/insights', '#/how-it-works', '#/about']);
      expect(html).toContain(`aria-label="${BRAND_LINE}"`);
    }
  });

  it('marks the current page in the nav', () => {
    expect(render('/insights')).toMatch(/aria-current="page"[^>]*>[^<]*Insights|Insights[^>]*aria-current="page"/);
  });

  it('an unknown path renders a not-found page inside the shell', () => {
    for (const path of ['/nope', '/relate']) {
      expect(render(path)).toContain('data-route="notfound"');
      expect(render(path)).toContain('<nav');
    }
  });

  describe('a saved case in the address', () => {
    const at = (path: string) => renderToStringAsync(<App backend={createFixtureBackend()} path={path} />);
    // OWNER-963: Trace is the ownership report whatever the address holds; there is no question form and no button to switch to one
    const REPORT = 'Loading the ownership report'; // what Trace says in the server render, before the graph is in
    const NO_FORM = /Open question form|Open ownership report|report-switch/;
    const aCase = (c: Record<string, unknown>) => encodeCase({ v: CASE_VERSION, d: 'demo', ...c } as never);

    it('without a case Trace is the ownership report, with no switch to a form', async () => {
      const html = await at('/explore?mode=relate');
      expect(html).toContain(REPORT);
      expect(html).not.toMatch(NO_FORM);
    });

    it('the old ?view=questions address opens the report too: nothing in the address opens a form any more', async () => {
      const html = await at('/explore?mode=relate&view=questions');
      expect(html).toContain(REPORT);
      expect(html).not.toMatch(NO_FORM);
    });

    it('a view-only case keeps the report view it was saved from', async () => {
      const html = await at(`/explore?mode=relate&case=${aCase({ w: { s: SIZE_STEPS[0]! } })}`);
      expect(html).toContain(REPORT);
      expect(html).not.toMatch(NO_FORM);
    });

    it('a case saved with the old form part opens the report, not a form', async () => {
      const html = await at(`/explore?mode=relate&case=${aCase({ f: { q: 'owners' } })}`);
      expect(html).toContain(REPORT);
      expect(html).not.toMatch(NO_FORM);
    });

    it('a case that cannot be read opens the report, and Explore says so with its notice, not with a form', async () => {
      const html = await at('/explore?mode=relate&case=not-a-case!');
      expect(html).toContain(REPORT);
      expect(html).not.toMatch(NO_FORM);
    });
  });

  it('the shell reads from the Backend seam only (no fetch, no network in the render)', async () => {
    const real = globalThis.fetch;
    let called = 0;
    globalThis.fetch = ((...a: unknown[]) => (called++, real(...(a as [any])))) as typeof fetch;
    try {
      await renderToStringAsync(<App backend={createFixtureBackend()} path="/explore" />);
    } finally {
      globalThis.fetch = real;
    }
    expect(called).toBe(0);
  });
});

// ---- the theme switch, in the fake DOM ----
describe('the theme switch', async () => {
  const { h, render } = await import('preact');
  const { act } = await import('preact/test-utils');
  const { FakeElement, installDom, tick } = await import('../genui/testdom');

  async function open() {
    const undoDom = installDom();
    // the real hero's engine watches data-theme with a MutationObserver; the fake DOM has none, so a no-op stands in
    const g = globalThis as { MutationObserver?: unknown };
    const hadObserver = 'MutationObserver' in g;
    const priorObserver = g.MutationObserver;
    g.MutationObserver = class { observe() {} disconnect() {} };
    const undo = () => { if (hadObserver) g.MutationObserver = priorObserver; else delete g.MutationObserver; undoDom(); };
    const dataset: Record<string, string> = {};
    (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset };
    const root = new FakeElement('div', null);
    (globalThis.window as unknown as { location: unknown; addEventListener(): void; removeEventListener(): void }).location = { hash: '' };
    Object.assign(globalThis.window, { addEventListener() {}, removeEventListener() {} });
    await act(async () => {
      render(h(App, { backend: createFixtureBackend(), path: '/' }), root as unknown as Element);
      await tick(10);
    });
    // unmount before the DOM is undone: the lazy Hero chunk may still be resolving and must not draw into a removed document
    const close = async () => { await act(async () => { render(null, root as unknown as Element); await tick(10); }); undo(); };
    return { root, dataset, undo: close };
  }
  const press = async (root: InstanceType<typeof FakeElement>, control: string) => {
    await act(async () => { root.byAttr('data-control', control)[0]!.click(); await tick(0); });
    return root.byAttr('data-control', control)[0]!;
  };

  it('the theme switch sets data-theme dark, then light again, and reports its state', async () => {
    const { root, dataset, undo } = await open();
    try {
      expect(dataset['theme']).toBe('light');
      let btn = await press(root, 'theme');
      expect(dataset['theme']).toBe('dark');
      expect(btn.getAttribute('aria-pressed')).toBe('true');
      btn = await press(root, 'theme');
      expect(dataset['theme']).toBe('light');
      expect(btn.getAttribute('aria-pressed')).toBe('false');
    } finally { await undo(); }
  });

  it('the header has no user contrast toggle; OS preferences drive contrast', async () => {
    const { root, undo } = await open();
    try { expect(root.byAttr('data-control', 'contrast')).toHaveLength(0); } finally { await undo(); }
  });

  it('the theme switch is a keyboard-reachable, named and enabled button', async () => {
    const { root, undo } = await open();
    try {
      const button = root.byAttr('data-control', 'theme')[0]!;
      expect(button.localName).toBe('button');
      expect((button.getAttribute('aria-label') ?? '').length).toBeGreaterThan(0);
      expect(button.attrs.has('disabled')).toBe(false);
    } finally { await undo(); }
  });
});
