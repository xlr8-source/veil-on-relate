// OWNER-1027: the rows of the Trace search never repeat. Two nodes that read the same get the detail that tells them apart.
import { describe, expect, it } from 'vitest';
import type { NodeChip } from '../../contracts/ui';
import { kindName } from '../../graph/kindName';
import { searchRows } from './subject';

const chip = (id: string, label: NodeChip['label'], text: string, sub: string | null = null): NodeChip => ({ id, label, text, sub, badge: null });
const names = (hits: NodeChip[]) => new Map(hits.map((n) => [n.id, kindName(n)] as const));
const read = (hits: NodeChip[]) => searchRows(hits, names(hits)).map((r) => [r.text, r.kind, r.detail]);

describe('searchRows', () => {
  it('rows that already differ in kind keep no extra detail', () => {
    const hits = [chip('c:1', 'Company', 'Alderbrook Holdings Ltd', 'ZZ030062'), chip('e:1', 'Entity', 'Alderbrook Holdings Ltd', 'Entity, Jersey')];
    expect(read(hits)).toEqual([['Alderbrook Holdings Ltd', 'Company', null], ['Alderbrook Holdings Ltd', 'Entity, Jersey', null]]);
  });
  it('two companies of one name are told apart by their company numbers', () => {
    const hits = [chip('c:1', 'Company', 'Harrowmoor Estates Ltd', 'ZZ030074'), chip('c:2', 'Company', 'Harrowmoor Estates Ltd', 'ZZ030075')];
    expect(read(hits)).toEqual([['Harrowmoor Estates Ltd', 'Company', 'ZZ030074'], ['Harrowmoor Estates Ltd', 'Company', 'ZZ030075']]);
  });
  it('two people of one masked name are told apart by their nationality and residence', () => {
    const hits = [chip('p:1', 'Person', 'Viktor T.', 'Swiss, lives in Switzerland'), chip('p:2', 'Person', 'Viktor T.', 'Dutch, lives in Netherlands')];
    expect(read(hits)).toEqual([['Viktor T.', 'Person', 'Swiss, lives in Switzerland'], ['Viktor T.', 'Person', 'Dutch, lives in Netherlands']]);
  });
  it('nodes that read alike in everything shown are told apart by their ids, the last detail there is', () => {
    const hits = [chip('p:V2109', 'Person', 'Leila R.', 'Irish, lives in Ireland'), chip('p:V4518', 'Person', 'Leila R.', 'Irish, lives in Ireland')];
    expect(read(hits)).toEqual([['Leila R.', 'Person', 'p:V2109'], ['Leila R.', 'Person', 'p:V4518']]);
    const bare = [chip('e:1', 'Entity', 'Quay Ltd'), chip('e:2', 'Entity', 'Quay Ltd')];
    expect(read(bare)).toEqual([['Quay Ltd', 'Entity', 'e:1'], ['Quay Ltd', 'Entity', 'e:2']]);
  });
  it('a node with no kind name reads with an empty kind, as before', () => {
    expect(searchRows([chip('p:1', 'Person', 'Jane D.')], new Map())).toEqual([{ id: 'p:1', text: 'Jane D.', kind: '', detail: null }]);
  });
});
