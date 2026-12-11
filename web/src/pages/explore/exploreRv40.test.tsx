// Owner ruling RV40: the hero's faint background nodes are part of the brand. The Explore chat panel carries them in its background, alive
// at its top and bottom edges and gone in the middle where answers sit, faintest at the bottom. D-58 (owner #630): ONLY the panels carry
// them. The explore-space round 1 took them off the chat and left fields on the page ground; the owner saw those as leftovers behind
// the panel, so the page ground has none (R2 item 3 took the side fields off) and the chat has its two fields again
// (exploreDecoInside.test.tsx holds the placement). The graph stage inside stays as it was.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DECO_SURFACES } from '../../deco-nodes/surfaces';
import { WEB } from '../../testing/contracts';

const read = (f: string): string => readFileSync(join(WEB, f), 'utf-8');
const bare = (f: string): string => read(f).replace(/\/\*[\s\S]*?\*\//g, '');
describe('Round 1: the Explore chat is a quiet flat surface', () => {
  // the chat's two decorative fields are pinned by rendering the page (exploreDecoInside, exploreRelateField), not by the JSX text
  it('keeps the worked-examples empty-state copy', () => {
    expect(read('src/chat/strings.ts')).toContain('Worked examples show what an AI answer looks like.');
  });
});

// R2 item 3 (Orbit, 27 Nov): the page ground beside the two panes carried the hero's faint nodes in its 16 px side gutters (RV40b), cut in half by the
// page edge: at 1440 dots peeked at x 0 to 10 (left of the graph) and x 1425 to 1440 (right of the chat). Measured in Chromium (hide the graph canvas:
// 0 pixels change in either strip; hide .deco-nodes: 853 and 790 pixels change), so they were this decoration, not graph nodes outside the fit. The
// page now ends at its margin with nothing in it, as the gap between the panes already did. The decoration inside the panels (the chat's fields, the
// Without AI panel's) is untouched.
describe('R2 item 3 and D-58: the page ground beside the graph and the chat carries no decoration (only the panels do)', () => {
  const src = read('src/pages/explore/Explore.tsx');
  const css = bare('src/pages/explore/explore.css');
  const rule = (sel: string): string => {
    const m = new RegExp(`(?:^|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
    if (!m) throw new Error(`no rule ${sel}`);
    return m[1]!;
  };

  it('Explore draws no field on the page ground: nothing before the heading, no gutter, gap or top surface, none in the stage', () => {
    const main = src.slice(src.indexOf('<main class="explore"'));
    const first = main.slice(main.indexOf('>') + 1, main.indexOf('<h1'));
    expect(first).not.toMatch(/DecoNodes/);
    for (const id of ['explore-left', 'explore-gap', 'explore-right', 'explore-top']) expect(main).not.toContain(`surface="${id}"`);
    const stage = main.slice(main.indexOf('<div class="explore-stage">'), main.indexOf('</section>'));
    expect(stage).not.toMatch(/DecoNodes/);
  });
  it('the only decoration Explore draws lies in the chat panel: its two fields (a new direct child of main would be a page size field again; OWNER-963: Trace\'s question form and its field are gone)', () => {
    expect([...src.matchAll(/<DecoNodes surface="([a-z-]+)"/g)].map((m) => m[1]).sort()).toEqual(['chat-bottom', 'chat-top']);
  });
  it('the surfaces of the gutters and the gap are gone, and so is every rule that placed a field on the page', () => {
    for (const id of ['explore-left', 'explore-gap', 'explore-right', 'explore-top']) expect(Object.keys(DECO_SURFACES)).not.toContain(id);
    expect(css).not.toMatch(/data-deco="explore-(left|gap|right)"/);
    expect(css).not.toMatch(/\.explore\s*>\s*\.deco-nodes/);
  });
  it('the page is the stacking context above 900 px (the sheet and scrim still paint over the header on a phone)', () => {
    // RV39 fix MUST-1: only above 900 px, so on a phone the sheet and its scrim still paint over the header (sheet/sheetLayer.test.ts)
    expect(css).toMatch(/@media not all and \(max-width: 900px\)\s*\{\s*\.explore\s*\{\s*position:\s*relative;\s*isolation:\s*isolate;\s*\}\s*\}/);
    expect(rule('.explore')).not.toMatch(/isolation|position:/);
  });
  it('the graph uses the workspace colour and keeps its clipped dotted grid', () => {
    const stage = rule('.explore-stage');
    expect(rule('.explore')).toMatch(/--explore-ground:\s*var\(--ground\)/);
    expect(stage).toMatch(/--graph-stage-ground:\s*var\(--explore-ground\)/);
    expect(stage).toMatch(/background-color:\s*var\(--graph-stage-ground\)/);
    expect(stage).toMatch(/background-image:\s*radial-gradient\(var\(--grid\) 1px, transparent 1px\)/);
    expect(stage).toMatch(/background-size:\s*24px 24px/);
    expect(stage).toMatch(/overflow:\s*hidden/);
  });
  it('one hairline separates the touching panes, with a visible edge in more contrast', () => {
    expect(rule('.explore-stage')).not.toMatch(/border:|box-shadow:/);
    expect(css).toMatch(/\.explore\[data-chat="open"\] \.explore-chat\s*\{[^}]*border-inline-start:\s*1px solid var\(--hair\)/);
    expect(css).toMatch(/@media \(prefers-contrast: more\) and \(min-width: 901px\)\s*\{[^}]*border-inline-start-color:\s*var\(--edge\)/);
  });
});
