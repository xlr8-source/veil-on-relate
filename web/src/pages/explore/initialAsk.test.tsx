// The Landing hands its question to Explore through the address (#/explore?ask=...). The panel asks it once, on its first mount.
import { afterEach, describe, expect, it } from 'vitest';
import { rig, type Rig } from '../../chat/testrig';

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

describe('ChatPanel initialAsk (Landing hand-off)', () => {
  it('asks the question once on mount: it shows as the visitor turn and the answer follows', async () => {
    const r = (current = await rig({ props: { initialAsk: 'Who controls Brindle Mill Foods Ltd?' } }));
    await r.advance(600);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.explore).toHaveBeenCalledWith({ text: 'Who controls Brindle Mill Foods Ltd?' });
    const turns = r.turns();
    expect(turns[0]!.getAttribute('data-role')).toBe('user');
    expect(turns[0]!.text).toContain('Who controls Brindle Mill Foods Ltd?');
    expect(turns.some((t) => t.getAttribute('data-role') === 'answer')).toBe(true);
  });

  it('a re-render does not ask it again, and a blank value asks nothing', async () => {
    const r = (current = await rig({ props: { initialAsk: 'one' } }));
    await r.advance(600);
    await r.setProps({ cypherOpen: true });
    await r.advance(600);
    expect(r.explore).toHaveBeenCalledTimes(1);
    await r.dispose();
    const b = (current = await rig({ props: { initialAsk: '   ' } }));
    await b.advance(600);
    expect(b.explore).not.toHaveBeenCalled();
  });

  it('with no initialAsk the panel asks nothing by itself', async () => {
    const r = (current = await rig());
    await r.advance(600);
    expect(r.explore).not.toHaveBeenCalled();
  });
});
