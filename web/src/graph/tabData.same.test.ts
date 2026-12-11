// R1 S1 fix (R1-FIX-1203, Codex P1-1 and Opus P3-1): "The picture matches" is said only when every field the picture shows is the same.
// A link's bounds, role, role class and appointment date are drawn in the link card, so a change in any of them is a change of picture.
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { sameGraph } from './tabData';

type Picture = Pick<GraphData, 'nodes' | 'edges'>;
const node = (id: string, label: 'Company' | 'Person', text: string) => ({ id, label, text, sub: null, badge: null });
const picture = (): Picture => ({
  nodes: [node('c:1', 'Company', 'Acme Ltd'), node('p:1', 'Person', 'Ada Example'), node('c:2', 'Company', 'Beta Ltd')],
  edges: [
    { id: 'o:1', type: 'OFFICER_OF', src: 'p:1', dst: 'c:1', lo: null, hi: null, text: null, role: 'director', role_class: 'board', appointed_on: '2019-04-01' },
    { id: 'k:1', type: 'CONTROLS', src: 'c:1', dst: 'c:2', lo: 25, hi: 50, text: '25 to 50 percent', role: null, role_class: null, appointed_on: null },
  ],
});
/** The same picture with one field of one link changed. */
const withEdge = (id: string, change: Partial<Picture['edges'][number]>): Picture => {
  const p = picture();
  return { ...p, edges: p.edges.map((e) => (e.id === id ? { ...e, ...change } : e)) };
};

describe('sameGraph compares every field a link shows', () => {
  it('holds for an identical picture with the rows in another order', () => {
    const p = picture();
    expect(sameGraph(p, { nodes: [...p.nodes].reverse(), edges: [...p.edges].reverse() })).toBe(true);
  });
  it('an OFFICER_OF role that changes is a change', () => {
    expect(sameGraph(picture(), withEdge('o:1', { role: 'secretary' }))).toBe(false);
  });
  it('an OFFICER_OF role class that changes is a change', () => {
    expect(sameGraph(picture(), withEdge('o:1', { role_class: 'executive' }))).toBe(false);
  });
  it('an OFFICER_OF appointment date that changes is a change', () => {
    expect(sameGraph(picture(), withEdge('o:1', { appointed_on: '2020-05-02' }))).toBe(false);
  });
  it('the bounds of a CONTROLS link that change are a change', () => {
    expect(sameGraph(picture(), withEdge('k:1', { lo: 26 }))).toBe(false);
    expect(sameGraph(picture(), withEdge('k:1', { hi: 51 }))).toBe(false);
  });
  it('an omitted optional field (an older snapshot) equals null', () => {
    const { role: _r, role_class: _c, appointed_on: _a, ...older } = picture().edges[1]!;
    const nulls = picture();
    const omitted: Picture = { ...nulls, edges: [nulls.edges[0]!, older] };
    expect(sameGraph(nulls, omitted)).toBe(true);
    expect(sameGraph(omitted, nulls)).toBe(true);
  });
});
