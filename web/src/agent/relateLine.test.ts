// Owner #1046: the Ask header and the answer card's footer read exactly one line, from one string (contracts/ui_text.json agent.relate_line), and no UI string names
// Claude or says VEIL's own code runs or answers the queries. Trace, Insights and the Explore graph work without AI, so the credit is Relate's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { AI_HEAD } from '../chat/strings';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { modeHead } from '../pages/explore/modeHead';
import type { Rows } from './rows';
import { RELATE_LINE } from './strings';
import { footerOf } from './viewParts';

const LINE = 'Relate runs the queries, right in your browser.';
const run = (over: Partial<Rows>): Rows => ({
  id: 'r1', tool: 'owners_of', columns: [], rows: [], total: 1, scope: '', links_read: '', ranBy: 'relate_tab', ms: 7, cut: false, ...over,
});

describe('one line for the header and the footer', () => {
  it('is the approved line, held in ui_text.json', () => {
    expect(uiText.agent.relate_line).toBe(LINE);
    expect(RELATE_LINE).toBe(LINE);
  });
  it('is the footer of a card whose queries Relate ran, whatever the tool and however long it took', () => {
    expect(footerOf([run({ ms: 7 })])).toBe(LINE);
    expect(footerOf([run({ tool: 'read_cypher', ms: 1234 }), run({ id: 'r2', tool: 'company_view', ranBy: 'relate_local' })])).toBe(LINE);
  });
  it('is no footer when the page, not Relate, ran a query (the page claims nothing it did not do)', () => {
    const row = { name: { id: 'c:A', label: 'Company', name: 'A Ltd' } };
    expect(footerOf([run({ ranBy: 'page', rows: [row] })])).toBeNull();
    expect(footerOf([run({ rows: [row] }), run({ id: 'r2', ranBy: 'page', rows: [row] })])).toBeNull();
  });
  it('is the line of the With AI header, with Relate behind it and on the page door', () => {
    expect(AI_HEAD.relate.line).toBe(LINE);
    expect(AI_HEAD.page.line).toBe(LINE);
    for (const ranBy of ['relate_tab', 'relate_local', 'page'] as const) {
      expect(modeHead('ai', 'byok', ranBy).line, ranBy).toBe(LINE);
    }
  });
  it('keeps the header label and the footer in step: both are the same string', () => {
    expect(AI_HEAD.relate.line).toBe(footerOf([run({})]));
  });
});

describe('no UI string names Claude or credits VEIL\'s own code with the queries (owner #1046)', () => {
  const files = ['web/src/chat/strings.ts', 'web/src/agent/strings.ts', 'web/src/agent/viewParts.ts', 'web/src/agent/bind.ts', 'web/src/pages/explore/modeHead.ts', 'contracts/ui_text.json'];
  it.each(files)('%s has no Claude or model id', (f) => {
    expect(readFileSync(join(REPO, f), 'utf-8')).not.toMatch(/Claude|claude-/);
  });
  it.each(files)('%s has no line saying VEIL\'s code runs or answers the queries', (f) => {
    expect(readFileSync(join(REPO, f), 'utf-8')).not.toMatch(/(VEIL|PRODUCT_NAME)[^\n]{0,20}(own )?code (runs|answers)|runs them on this page/i);
  });
});
