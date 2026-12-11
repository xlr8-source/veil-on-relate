// HOME-DECO-FAINT (owner #669): the "Your turn" box on Home carries the same faint decorative nodes as the AI chat panel. One look, one
// source: the layer's weight is ONE rule in deco-nodes.css, the node and edge look is not scoped to a page, and the spread, strength and
// variation of the Home surfaces are the chat surface's, from one constant in surfaces.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRules } from '../chat/cssTokens';
import { WEB } from '../testing/contracts';
import { buildDeco } from './deco';
import { DECO_FAINT, DECO_SURFACES } from './surfaces';

const FILES = [
  'src/deco-nodes/deco-nodes.css', 'src/chat/chat.css', 'src/chat/modeHead.css', 'src/pages/landing/landing.css', 'src/pages/landing/diagram.css',
  'src/pages/explore/explore.css', 'src/pages/explore/sheet/sheet.css',
];
const rules = FILES.flatMap((f) => parseRules(readFileSync(join(WEB, f), 'utf-8')).map((r) => ({ ...r, file: f })));
const HOME = ['pair', 'pair-tall'] as const;

describe('Home and the chat panel share one faint style', () => {
  it('the Home surfaces and the chat panel\'s top surface take spread, strength and variation from the same constant', () => {
    for (const id of [...HOME, 'chat-top'] as const) {
      const s = DECO_SURFACES[id];
      expect({ spread: s.spread, strength: s.strength, vary: s.vary }, id).toEqual(DECO_FAINT);
    }
  });
  it('the nodes are drawn at the same size on Home and in the chat panel', () => {
    const sizes = (id: 'pair' | 'pair-tall' | 'chat-top') => [...new Set(buildDeco(DECO_SURFACES[id]).r)].sort();
    expect(sizes('pair')).toEqual(sizes('chat-top'));
    expect(sizes('pair-tall')).toEqual(sizes('chat-top'));
  });
  it('the layer\'s weight is ONE rule in deco-nodes.css (half), and no other rule in the style sheets sets the opacity of a decorative layer', () => {
    const own = rules.filter((r) => r.file === 'src/deco-nodes/deco-nodes.css' && r.selector === '.deco-nodes' && r.at === null);
    expect(own.length).toBe(1);
    expect(own[0]!.decls.get('opacity')).toBe('.5');
    const others = rules.filter((r) => /deco-nodes|dn-svg|data-deco/.test(r.selector) && r.decls.has('opacity') && !(r.file === 'src/deco-nodes/deco-nodes.css' && r.selector === '.deco-nodes' && r.at === null));
    expect(others.map((r) => `${r.file} ${r.at ?? ''} ${r.selector}`)).toEqual([]);
  });
  it('the edge and node look is not scoped to a page: no rule in deco-nodes.css names the Explore page, and no Home rule restyles a node or an edge', () => {
    expect(rules.filter((r) => r.file === 'src/deco-nodes/deco-nodes.css' && /data-page/.test(r.selector)).map((r) => r.selector)).toEqual([]);
    const own = rules.filter((r) => r.file !== 'src/deco-nodes/deco-nodes.css' && /dn-edge|dn-node|dn-svg/.test(r.selector));
    expect(own.map((r) => `${r.file} ${r.selector}`)).toEqual([]);
    const edge = rules.find((r) => r.selector === '.dn-edge')!;
    expect(edge.decls.get('stroke')).toBe('var(--deco-link)');
    expect(edge.decls.get('stroke-width')).toBe('var(--deco-link-width)');
  });
});
