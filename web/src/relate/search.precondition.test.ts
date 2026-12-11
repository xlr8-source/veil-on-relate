// The data precondition of company search on Relate (RELATE-DESIGN sec 2.4, Orbit Q7): find_company matches `toLower(c.name) CONTAINS $q OR
// toLower(c.number) CONTAINS $q` with the page's folded needle (search.ts fold), so it finds what the page finds only when every company name
// and number folds to its plain lower case (no accents, no runs of spaces, no edge spaces), and when the store's name and number are the
// page's text and sub. This test holds that for the demo snapshot; tabEngine.ts foldsPlain checks it again on whatever graph the page draws,
// once, and keeps the page search where it fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { packLines, readPack } from '../core/relate/loader';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { parseDescriptor, type PackLine } from '../core/relate/protocol';
import { fold } from './search';
import { foldsPlain } from './tabEngine';
import { demoGraph } from './tabEngine.testutil';

describe('company names and numbers in the demo snapshot fold to their plain lower case', () => {
  let lines: PackLine[] = [];
  beforeAll(async () => {
    const dir = join(REPO, 'web', 'public', 'data', 'demo');
    const desc = parseDescriptor(JSON.parse(readFileSync(join(dir, 'tab-store.json'), 'utf-8')));
    lines = [...packLines(await readPack(new Uint8Array(readFileSync(join(dir, desc.pack.path))), desc))];
  }, 60_000);

  it('every page company: fold(text) is text.toLowerCase(), and fold(sub) is sub.toLowerCase()', () => {
    const bad = demoGraph().nodes.filter((n) => n.label === 'Company' && (fold(n.text) !== n.text.toLowerCase() || (n.sub !== null && fold(n.sub) !== n.sub.toLowerCase())));
    expect(bad.map((n) => n.id)).toEqual([]);
    expect(foldsPlain(demoGraph())).toBe(true);
  });
  it('the store holds the same name and number as the page for all 490 companies (so Relate matches the same text)', () => {
    const page = new Map(demoGraph().nodes.filter((n) => n.label === 'Company').map((n) => [n.id, n]));
    const store = lines.filter(([l]) => l === 'Company').map(([, r]) => r);
    expect(store).toHaveLength(488);  // OWNER-998B: the 800-node cut (was 490)
    const differ = store.filter((r) => page.get(r.id as string)?.text !== r.name || page.get(r.id as string)?.sub !== r.number);
    expect(differ.map((r) => r.id)).toEqual([]);
    expect(page.size).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
  });
  it('foldsPlain refuses a dataset with an accent, a run of spaces or an edge space (the tab engine then keeps the page search)', () => {
    const one = (text: string) => ({ nodes: [{ id: 'c:X1', label: 'Company' as const, text, sub: 'X1', badge: null }] });
    expect(foldsPlain(one('Plain Name Ltd'))).toBe(true);
    for (const t of ['Café Ltd', 'Two  Spaces Ltd', ' Edge Ltd', 'Edge Ltd ', 'Ｆullwidth']) expect(foldsPlain(one(t)), t).toBe(false);
  });
});
