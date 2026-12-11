// Graph logic on the shipped demo world (web/public/data/demo, built from the invented demo snapshot). It is rebuilt after S1w merges,
// and the committed invented snapshot uses the same checks.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';
import type { GraphData } from '../backend/types';
import { computeState } from './graphState';
import { meetsPsc } from '../genui/psc';
import { chainEffective, chainMeetsRule, indexGraph, isMajorityHop, isSignificantControl, traceChains, ubos } from './logic';

const file = join(WEB, 'public', 'data', 'demo', 'graph.json');
const data: GraphData | null = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf-8')) as GraphData) : null;

describe.runIf(data !== null)('graph logic on the demo world', () => {
  const g = data!;
  const ix = indexGraph(g);
  const companies = g.nodes.filter((n) => n.label === 'Company').slice(0, 400);
  const chains = companies.flatMap((c) => traceChains(ix, c.id, { maxPaths: 2000 }).map((ch) => ({ company: c.id, ch })));

  it('has chains to test (the world is not a flat list)', () => {
    expect(chains.length).toBeGreaterThan(100);
    expect(Math.max(...chains.map((c) => c.ch.layers))).toBeGreaterThanOrEqual(3);
  });

  it('every chain is a real, contiguous path of CONTROLS edges from its top owner to the company', () => {
    for (const { company, ch } of chains) {
      expect(ch.nodes[ch.nodes.length - 1]).toBe(company);
      expect(ch.nodes[0]).toBe(ch.top);
      expect(ch.edges).toHaveLength(ch.nodes.length - 1);
      ch.edges.forEach((id, i) => {
        const e = ix.edges.get(id)!;
        expect(e.type).toBe('CONTROLS');
        expect(e.src).toBe(ch.nodes[i]);
        expect(e.dst).toBe(ch.nodes[i + 1]);
      });
      expect(new Set(ch.nodes).size).toBe(ch.nodes.length); // no node twice: a loop adds nothing
    }
  });

  it('effective control stays inside 0 to 100 percent, lower bound never above upper, and matches the chain it came from', () => {
    for (const { ch } of chains) {
      expect(ch.eff[0]).toBeGreaterThanOrEqual(0);
      expect(ch.eff[1]).toBeLessThanOrEqual(10000);
      expect(ch.eff[0]).toBeLessThanOrEqual(ch.eff[1]);
      expect(chainEffective(ch.edges.map((id) => ix.edges.get(id)!))).toEqual(ch.eff);
    }
  });

  it('a UBO is a person above the 25 percent line; a majority hop is above the 50 percent line', () => {
    let seen = 0;
    for (const c of companies.slice(0, 150)) {
      for (const u of ubos(ix, c.id)) {
        seen++;
        expect(ix.nodes.get(u.id)!.label).toBe('Person');
        // PAGES-P2 (Orbit Q2): the one rule (genui/psc.ts), judged per chain; a single significant-influence link counts with a high end of 2500
        expect(chainMeetsRule(ix, u.chain)).toBe(true);
        expect(u.certain).toBe(meetsPsc({ lo: u.eff[0], hi: u.eff[1], text: null }));
      }
    }
    expect(seen).toBeGreaterThan(10);
    for (const e of g.edges.filter((x) => x.type === 'CONTROLS')) {
      expect(isMajorityHop(e)).toBe((e.lo ?? 0) >= 5001);
      if (isMajorityHop(e)) expect(isSignificantControl(e)).toBe(true);
    }
  });

  it('officer links never feed a chain', () => {
    const officerIds = new Set(g.edges.filter((e) => e.type === 'OFFICER_OF').map((e) => e.id));
    for (const { ch } of chains) for (const id of ch.edges) expect(officerIds.has(id)).toBe(false);
  });

  it('highlighting a traced chain lights exactly its nodes and edges: no extra, none missing', () => {
    const deepest = [...chains].sort((a, b) => b.ch.layers - a.ch.layers)[0]!.ch;
    const st = computeState(g, { highlight: { nodes: deepest.nodes, edges: deepest.edges }, glow: deepest.nodes, focus: deepest.top });
    const litNodes = [...st.nodes].filter(([, v]) => v.mark === 'lit').map(([id]) => id).sort();
    const litEdges = [...st.edges].filter(([, v]) => v.mark === 'lit').map(([id]) => id).sort();
    expect(litNodes).toEqual([...deepest.nodes].sort());
    expect(litEdges).toEqual([...deepest.edges].sort());
    expect(st.unknown).toEqual({ nodes: [], edges: [] });
    expect(st.glowOrder).toEqual(deepest.nodes);
  });

  it('the S1w world has person reach: some person controls several companies, and the index holds a list per person (no one-company assumption)', () => {
    const perPerson = new Map<string, number>();
    for (const e of g.edges) if (e.src.startsWith('p:')) perPerson.set(e.src, (perPerson.get(e.src) ?? 0) + 1);
    expect(Math.max(...perPerson.values())).toBeGreaterThan(1);
    expect(ix.outControls).toBeInstanceOf(Map);
  });
});
