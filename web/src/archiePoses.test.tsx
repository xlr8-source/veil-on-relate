// BRAND-ARCHIE-POSES (owner #651, runner D-42): every spot that shows Archie draws its OWN official pose, and no pose is drawn twice. The Landing
// pair keeps the laptop; the chat avatar takes the kit's default pose. The faceless arch is the logo shape and the sparkle flair is the same smile,
// so neither is a pose here. The AI pane's empty and loading states and the Explore error state get no Archie (no distinct, fitting pose is left).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { renderToString, renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRules } from './chat/cssTokens';
import { PANE_ARCHIE_H, PANE_ARCHIE_W, PANE_V } from './chat/paneMascot';
import { rig, withTokens, type Rig } from './chat/testrig';
import { WEB } from './testing/contracts';

const LAPTOP = 'archie-relate-laptop.webp';
const MASCOT = 'archie-mascot.png';
const base = (src: string) => src.slice(src.lastIndexOf('/') + 1);
/** Every image of the page whose file name has "archie" in it (by the file name only: the checkout path may hold the word too), as its tag. */
const archies = (html: string) => (html.match(/<img[^>]*>/g) ?? []).filter((t) => /\ssrc="[^"]*\/[^"/]*archie[^"/]*"/i.test(t));
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '';

describe('the registry: one persona per spot, never the same file twice', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('on: the chat avatar is the default pose and the Landing pair is the laptop pose, two static images with their own plain-English alt text', async () => {
    const { chatPersona, landingPersona, PERSONAS } = await import('./mascot/registry');
    const chat = chatPersona();
    const landing = landingPersona();
    if (chat.kind !== 'static' || landing.kind !== 'static') throw new Error('both spots draw a still image with the switch on');
    expect([base(chat.src), base(landing.src)]).toEqual([MASCOT, LAPTOP]);
    expect(chat.src).not.toBe(landing.src);
    expect(chat.alt).not.toBe(landing.alt);
    expect(chat.alt).toMatch(/^Archie, the Relate mascot: .*smiling/);
    expect(landing.alt).toMatch(/^Archie, the Relate mascot: .*laptop/);
    for (const p of [chat, landing]) expect(p.alt, p.id).not.toMatch(/[<>"]/);
    // the chat's registry is unchanged in shape: the V and "archie" (the avatar); the Landing's pose is not a chat persona
    expect(chat.id).toBe('archie');
    expect(Object.keys(PERSONAS).sort()).toEqual(['archie', 'v']);
  });

  it('off: no Archie anywhere; the Landing pair is the V alone, like the chat', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const { chatPersona, landingPersona } = await import('./mascot/registry');
    expect(chatPersona().id).toBe('v');
    expect(landingPersona().id).toBe('v');
    expect(landingPersona().kind).toBe('rig');
  });
});

describe('the pages: each spot draws its pose once, and the other spots hold no Archie', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const render = async (path: string) => {
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    return path === '/' ? renderToStringAsync(h(App, { backend: createFixtureBackend(), path })) : Promise.resolve(renderToString(h(App, { backend: createFixtureBackend(), path })));
  };

  it('Landing: the pair draws the laptop pose at 96 px beside the V, and no other Archie is on the page', async () => {
    const tags = archies(await render('/'));
    expect(tags).toHaveLength(1);
    expect(base(attr(tags[0]!, 'src'))).toBe(LAPTOP);
    expect(tags[0]).toContain('landing-pair-img');
    expect([attr(tags[0]!, 'width'), attr(tags[0]!, 'height')]).toEqual(['96', '96']);
  });

  it('Explore: the chat avatar draws the default pose at the size of the V beside it, and nothing else on the page is an Archie (the AI pane\'s empty state holds none)', async () => {
    const html = await render('/explore');
    const tags = archies(html);
    expect(tags).toHaveLength(1);
    expect(base(attr(tags[0]!, 'src'))).toBe(MASCOT);
    const head = /<header[^>]*data-chat="head"[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    expect(head, 'the avatar is in the chat header').toContain(MASCOT);
    // as high as the V's drawn body next to it (PANE-MASCOT, paneMascot.ts): the V in its 44 px square, Archie 24 high at his own ratio
    const sizes = (head.match(/<(?:svg|img)\s[^>]*>/g) ?? []).map((t) => [attr(t, 'width'), attr(t, 'height')]);
    expect(sizes).toEqual([[String(PANE_V), String(PANE_V)], [String(PANE_ARCHIE_W), String(PANE_ARCHIE_H)]]);
  });

  it('no page draws one pose twice', async () => {
    for (const path of ['/', '/explore', '/insights', '/relate']) {
      const files = archies(await render(path)).map((t) => base(attr(t, 'src')));
      expect(new Set(files).size, `${path}: ${files.join(', ')}`).toBe(files.length);
    }
  });
});

describe('the AI pane: Archie is the header avatar and nowhere else, empty or loading', () => {
  let current: Rig | null = null;
  afterEach(async () => { await current?.dispose(); current = null; });

  it('the empty state (no question yet) and the loading state (the pending row on screen) hold no Archie; the header holds the one avatar', async () => {
    current = await rig();
    const r = current;
    withTokens(); // without the motion tokens a question has no thinking beat, so no pending row is ever drawn
    const pending = () => r.root.byAttr('data-chat', 'pending').length;
    // by file name: the answer card's "powered by Relate" badge is a lockup image and is no Archie
    const poses = (cls: string) => r.root.byClass(cls)[0]!.byTag('img').map((i) => base(i.getAttribute('src') ?? '')).filter((n) => /archie/i.test(n));
    expect(pending()).toBe(0);
    expect(poses('chat-head')).toEqual([MASCOT]);
    expect(poses('chat-body')).toEqual([]);
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.enter();
    await r.advance(10);
    expect(pending(), 'the loading row is on screen').toBe(1);
    expect(poses('chat-body')).toEqual([]);
    expect(poses('chat-head')).toEqual([MASCOT]);
    await r.advance(800); // the beat ends and the answer takes the row's place
    expect(pending(), 'the answer replaced the loading row').toBe(0);
    expect(r.root.byAttr('data-genui-card').length).toBeGreaterThan(0);
    expect(poses('chat-body')).toEqual([]);
    expect(poses('chat-head')).toEqual([MASCOT]);
  });
});

describe('the avatar is not square (512 by 411) and still stands on the V\'s bottom line', () => {
  it('mascot.css lets a still image sit at the bottom of its square, so the pair keeps one baseline', () => {
    const rules = parseRules(readFileSync(join(WEB, 'src', 'mascot', 'mascot.css'), 'utf-8')).filter((r) => r.selector === '.mascot-img');
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.some((r) => /bottom/.test(r.decls.get('object-position') ?? ''))).toBe(true);
    expect(rules.some((r) => r.decls.get('object-fit') === 'contain')).toBe(true);
  });
});
