// Every chain card uses the fictional demo wording, including cards served through the local runtime store.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { BackendContext } from '../app/context';
import { createFixtureBackend } from '../backend/fixture';
import { parseUiPayload, type ChainCard, type UiPayload } from '../contracts/ui';
import { exampleFiles } from '../testing/contracts';
import { withDoor } from '../pages/testkit';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';
import { FakeElement, installDom, mount, tick } from './testdom';

const build = vi.hoisted(() => ({ target: 'site' as 'site' | 'local' }));
vi.mock('../app/target', async (importOriginal) => ({ ...(await importOriginal<object>()), get TARGET() { return build.target; }, get IS_LOCAL() { return build.target === 'local'; } }));

const DEMO_UBO = "Beneficial owner (by the register's test, in the demo data)";
const DEMO_CONNECTED = 'Connected, in the demo data';

const example = (): UiPayload => parseUiPayload(exampleFiles('ui').find((f) => f.name === 'chain_card.json')!.data);
const chain = (p: UiPayload) => p.components.find((c) => c.kind === 'chain_card' && c.variant === 'owners') as unknown as ChainCard;
const weak = (): UiPayload => {
  const p = example();
  const c = chain(p);
  const w: ChainCard = { ...c, effective: { lo: 1, hi: 2500, text: 'up to 25 percent' }, hops: c.hops.map((x, i) => (i === 0 ? { ...x, edge: { ...x.edge!, lo: 1, hi: 2500, text: 'up to 25 percent' } } : x)) };
  return { ...p, components: [w] };
};

let undo = () => {};
afterEach(() => { undo(); build.target = 'site'; });

async function kicker(payload: UiPayload, opts: { target: 'site' | 'local'; door?: 'fixture' | 'local' | 'site' | null }): Promise<string> {
  build.target = opts.target;
  undo = installDom();
  const hub = createActionHub({ graph: null, base: payload.sync });
  const tree = h(GenUiPayload as never, { payload, hub, applySync: false } as never);
  const root: FakeElement = await mount(opts.door === null ? tree : h(BackendContext.Provider, { value: withDoor(createFixtureBackend(), opts.door ?? 'fixture') }, tree));
  await act(async () => { await tick(10); });
  return root.byAttr('data-owner-label')[0]!.text;
}

describe('the card kickers follow the data source', () => {
  it('a local door uses the same fictional wording, both kickers', async () => {
    expect(await kicker(example(), { target: 'local', door: 'local' })).toBe(DEMO_UBO);
    undo();
    expect(await kicker(weak(), { target: 'local', door: 'local' })).toBe(DEMO_CONNECTED);
  });

  it('the fictional demo world says "in the demo data", both kickers', async () => {
    expect(await kicker(example(), { target: 'site', door: 'site' })).toBe(DEMO_UBO);
    undo();
    expect(await kicker(weak(), { target: 'site', door: 'site' })).toBe(DEMO_CONNECTED);
  });

  it('the recorded fixture door says demo, in the local build too', async () => {
    expect(await kicker(example(), { target: 'local', door: 'fixture' })).toBe(DEMO_UBO);
    undo();
    expect(await kicker(weak(), { target: 'local', door: 'fixture' })).toBe(DEMO_CONNECTED);
  });

  it('the site build never claims the filed source, even on a local door', async () => {
    expect(await kicker(example(), { target: 'site', door: 'local' })).toBe(DEMO_UBO);
  });

  it('before Health arrives the safe wording shows', async () => {
    build.target = 'local';
    undo = installDom();
    const p = example();
    const never = { ...createFixtureBackend(), health: () => new Promise<never>(() => {}) };
    const root = await mount(h(BackendContext.Provider, { value: never }, h(GenUiPayload as never, { payload: p, hub: createActionHub({ graph: null, base: p.sync }), applySync: false } as never)));
    expect(root.byAttr('data-owner-label')[0]!.text).toBe(DEMO_UBO);
  });

  it('a card with no app around it keeps the contract wording', async () => {
    expect(await kicker(example(), { target: 'local', door: null })).toBe(DEMO_UBO);
  });

  it('the register\'s test still decides the label on the demo world: a weak chain is never called a beneficial owner', async () => {
    const text = await kicker(weak(), { target: 'site', door: 'site' });
    expect(text).not.toMatch(/beneficial owner/i);
  });

  it('the wording comes from the contract', () => {
    expect(uiText.genui.owners_kicker_demo).toBe(DEMO_UBO);
    expect(uiText.genui.connected_kicker_demo).toBe(DEMO_CONNECTED);
    expect(uiText.genui).not.toHaveProperty('owners_kicker');
    expect(uiText.genui).not.toHaveProperty('connected_kicker');
  });
});
