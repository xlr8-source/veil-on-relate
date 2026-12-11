// G1b v2 chat lane (rulings T6, T7, G4): every door uses words that match the fictional dataset.
// The Landing is the page whose hub has no graph (hub.hasGraph false).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { BackendContext } from '../app/context';
import { createFixtureBackend } from '../backend/fixture';
import { parseUiPayload, type UiPayload } from '../contracts/ui';
import { withDoor } from '../pages/testkit';
import { exampleFiles, WEB } from '../testing/contracts';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';
import { FakeElement, graphDouble, installDom, mount, tick } from './testdom';

const build = vi.hoisted(() => ({ target: 'site' as 'site' | 'local' }));
vi.mock('../app/target', async (importOriginal) => ({ ...(await importOriginal<object>()), get TARGET() { return build.target; }, get IS_LOCAL() { return build.target === 'local'; } }));

const example = (name: string): UiPayload => parseUiPayload(exampleFiles('ui').find((f) => f.name === `${name}.json`)!.data);
const fixtureUi = (file: string): UiPayload => parseUiPayload((JSON.parse(readFileSync(join(WEB, 'src', 'fixtures', file), 'utf-8')) as { ui: unknown }).ui);

type Door = 'local' | 'fixture' | 'unknown';
let undo = () => {};
afterEach(() => { undo(); build.target = 'site'; });

/** Draw a payload on one door. `graph` false is the Landing (no graph behind the hub). */
async function draw(payload: UiPayload, door: Door, opts: { graph?: boolean } = {}): Promise<FakeElement> {
  build.target = door === 'local' ? 'local' : 'site';
  undo = installDom();
  const hub = createActionHub({ graph: opts.graph === false ? null : graphDouble(), base: payload.sync });
  const tree = h(GenUiPayload as never, { payload, hub, applySync: false } as never);
  const backend = door === 'unknown'
    ? { ...createFixtureBackend(), health: () => new Promise<never>(() => {}) }
    : withDoor(createFixtureBackend(), door === 'local' ? 'local' : 'fixture');
  const root = await mount(h(BackendContext.Provider, { value: backend }, tree));
  await act(async () => { await tick(10); });
  return root;
}

/** What a screen reader gets: the text with every aria-hidden subtree left out. */
function atText(e: FakeElement): string {
  const walk = (n: { childNodes: unknown[] }): string => n.childNodes.map((c) => {
    if (c instanceof FakeElement) return c.getAttribute('aria-hidden') === 'true' ? '' : walk(c);
    return (c as { textContent: string }).textContent;
  }).join('');
  return walk(e).replace(/\s+/g, ' ').trim();
}

describe('M3: the effective-control words (chain card and band chart) match the fictional data', () => {
  const chainText = async (door: Door) => {
    const root = await draw(example('chain_card'), door);
    undo();
    return { label: root.byClass('gu-effective-label')[0]!.text, note: root.byClass('range-note')[0]!.text };
  };
  const bandNote = async (door: Door) => {
    const root = await draw(example('band_chart'), door);
    undo();
    return root.byAttr('data-kind', 'band_chart').flatMap((c) => c.byClass('range-note')).map((n) => n.text);
  };

  it('local door: fictional control-band wording', async () => {
    const t = await chainText('local');
    expect(t).toEqual({ label: 'Effective control, from the control bands', note: 'a range from the bands, not an exact figure' });
    expect(await bandNote('local')).toEqual(['a range from the bands, not an exact figure']);
    expect(JSON.stringify(t)).not.toMatch(/filed/i);
  });
  it('unknown door (Health not back): the demo words', async () => {
    expect((await chainText('unknown')).label).toBe('Effective control, from the control bands');
    expect(await bandNote('unknown')).toEqual(['a range from the bands, not an exact figure']);
  });
  it('the words come from the contract', () => {
    expect(uiText.genui.effective_demo).toBe('Effective control, from the control bands');
    expect(uiText.genui.range_note_demo).toBe('a range from the bands, not an exact figure');
  });
});

describe('M6, S11: the Landing words for the badges (hub has no graph); the raw chip value still decides the logic', () => {
  const badges = (root: FakeElement) => root.byClass('gu-badge').map((b) => b.text);
  const hopVars = (root: FakeElement) => root.byAttr('data-hop').map((li) => `${li.style['--hop']}/${li.style['--link']}`);

  it('with a graph (Explore) the contract words are drawn: "Top", "You asked"', async () => {
    expect(badges(await draw(example('chain_card'), 'fixture'))).toEqual(expect.arrayContaining(['Top', 'You asked']));
  });
  it('without a graph (Landing) the chips read "Top owner" and "Asked about", on every door', async () => {
    for (const door of ['local', 'fixture', 'unknown'] as const) {
      const b = badges(await draw(example('chain_card'), door, { graph: false }));
      undo();
      expect(b, door).toEqual(expect.arrayContaining(['Top owner', 'Asked about']));
      expect(b, door).not.toContain('You asked');
      expect(b, door).not.toContain('Top');
    }
  });
  it('the draw-in order is the same either way: it is decided by the raw chip value, not by the words drawn', async () => {
    const withGraph = hopVars(await draw(example('chain_card'), 'fixture'));
    undo();
    expect(hopVars(await draw(example('chain_card'), 'fixture', { graph: false }))).toEqual(withGraph);
  });
  it('the words come from the contract and the contract values are unchanged', () => {
    expect(uiText.genui.badge_target_landing).toBe('Asked about');
    expect(uiText.genui.badge_top_owner).toBe('Top owner');
    expect(uiText.badges.target).toBe('You asked');
    expect(uiText.badges.top).toBe('Top');
  });
});

describe('S5: a chain-card hop is a button only where it can do something', () => {
  it('with a graph the hop is a button named "Zoom to ..." that zooms', async () => {
    const root = await draw(example('chain_card'), 'fixture');
    const hits = root.byAttr('data-control', 'hop');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.localName).toBe('button');
    expect(hits[0]!.getAttribute('aria-label')).toMatch(/^Zoom to /);
    expect(root.byClass('gu-hop-hit').every((e) => !e.attrs.has('data-static'))).toBe(true);
  });
  it('without a graph (Landing) it is plain text: a div, no button, no "Zoom to", marked data-static', async () => {
    for (const door of ['local', 'fixture'] as const) {
      const root = await draw(example('chain_card'), door, { graph: false });
      undo();
      const hits = root.byClass('gu-hop-hit');
      expect(hits.length, door).toBeGreaterThan(0);
      for (const e of hits) {
        expect(e.localName, door).toBe('div');
        expect(e.attrs.has('data-static'), door).toBe(true);
        expect(e.getAttribute('aria-label'), door).toBeNull();
        expect(e.getAttribute('tabindex'), door).toBeNull();
      }
      expect(root.byAttr('data-control', 'hop').length, door).toBe(0);
      expect(root.text, door).not.toContain('Zoom to');
      // the names stay on the page
      expect(root.byClass('gu-hop-name').map((n) => n.text)).toContain('Jane D.');
    }
  });
  it('the style sheet gives the static hop no pointer cursor and no hover wash', () => {
    const css = readFileSync(join(WEB, 'src/genui/genui.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.gu-hop-hit\[data-static\][^{]*\{[^}]*cursor:\s*default/);
    // every hover rule of the hop wash is limited to the live (button) hop
    expect(css).toMatch(/\.gu-hop-hit:not\(\[data-static\]\):hover::before/);
    expect(css).not.toMatch(/(^|[,}\s])\.gu-hop-hit:hover::before/);
  });
});

describe('G4: the origin chip of a fixed tool query reads "fixed query", on every door', () => {
  it('typed is drawn as "fixed query"; the mixed block reads fixed query, translated, yours, and no chip says agent', async () => {
    const typed = fixtureUi('explore_step.json');
    for (const door of ['local', 'fixture', 'unknown'] as const) {
      const root = await draw(typed, door);
      undo();
      expect(root.byClass('gu-chip').map((c) => c.text), door).toContain('fixed query');
      expect(root.text, door).not.toMatch(/\btyped\b/);
    }
    const mixed = await draw(example('cypher_block'), 'fixture');
    // G15: the Cypher chip never says "agent" (read_cypher is a stub; the agent does not write this query)
    expect(mixed.byClass('gu-chip').map((c) => c.text)).toEqual(['fixed query', 'translated', 'yours']);
    expect(mixed.text).not.toMatch(/\bagent\b/i);
  });
  it('the contract keeps "typed" under origins and adds the label key', () => {
    expect(uiText.genui.origins.typed).toBe('typed');
    expect(uiText.genui.origin_typed_label).toBe('fixed query');
  });
});

describe('S1: the source line names the query and fictional data on every door', () => {
  const source = (root: FakeElement) => root.byAttr('data-source').map((e) => e.text);
  it('local door names the query and demo data without a raw tool name', async () => {
    const lines = source(await draw(fixtureUi('explore_step.json'), 'local'));
    expect(lines).toContain('Source: the owners query, demo data');
  });
  it('fixture door and unknown door: ", demo data" is appended', async () => {
    for (const door of ['fixture', 'unknown'] as const) {
      const lines = source(await draw(fixtureUi('explore_step.json'), door));
      undo();
      expect(lines, door).toContain('Source: the owners query, demo data');
    }
  });
  it('no door ever prints a raw tool name (owners_of, view_owners, find_company ...), and a repeated name is said once', async () => {
    for (const door of ['local', 'fixture'] as const) {
      for (const p of [example('chain_card'), fixtureUi('agent_run.json'), fixtureUi('explore_step.json')]) {
        const root = await draw(p, door);
        undo();
        for (const line of source(root)) expect(line, `${door} ${line}`).not.toMatch(/[a-z]_[a-z]/);
      }
    }
    const root = await draw(example('chain_card'), 'local');
    expect([...new Set(source(root))]).toEqual(['Source: the owners query, the query, demo data']);
  });
  it('an answer claim names its source the same way', async () => {
    const root = await draw(example('answer'), 'fixture');
    const claim = root.byAttr('data-claim')[0]!.byAttr('data-source')[0]!;
    expect(claim.text).not.toMatch(/[a-z]_[a-z]/);
    expect(claim.text).toMatch(/^(Source|Checked against): the owners query/);
  });
  it('a card with no tool still says so', async () => {
    const root = await draw(example('cypher_block_restored'), 'fixture');
    expect(source(root).join(' ')).not.toMatch(/Source:/);
  });
});

describe('S12: each count is exposed once to assistive tech', () => {
  it('a counter has one real number for a screen reader and a hidden moving copy', async () => {
    const root = await draw(example('chain_card'), 'fixture');
    const counts = root.byClass('gu-count');
    expect(counts.length).toBeGreaterThan(0);
    for (const c of counts) {
      expect(c.byClass('gu-count-real').length).toBe(1);
      expect(c.byClass('gu-count-live')[0]!.getAttribute('aria-hidden')).toBe('true');
      expect(atText(c)).toMatch(/^\d+$/);
    }
  });
  it('the chain meta line reads "2 links" once, the count chart reads each number once', async () => {
    const root = await draw(example('chain_card'), 'fixture');
    const meta = root.byClass('gu-chain-meta')[0]!;
    expect(atText(meta)).toBe(`${meta.byClass('gu-count-real')[0]!.text} links, top first`);
    const chart = await draw(example('band_chart'), 'fixture');
    const counted = chart.byAttr('data-kind', 'band_chart').filter((k) => k.byClass('gu-count').length > 0);
    expect(counted.length).toBeGreaterThan(0);
    for (const c of counted.flatMap((k) => k.byClass('gu-bar-text'))) {
      expect(atText(c).match(/\d+/g) ?? [], c.text).toHaveLength(1); // "38 companies": the number once, not "38 38"
    }
  });
});
