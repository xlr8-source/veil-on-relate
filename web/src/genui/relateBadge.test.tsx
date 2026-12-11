// CREDIT-ONCE (owner #667): the Cypher card used to carry a small "powered by" + Relate lockup badge (D-59 placement 2). It is gone: the footer is the one
// credit of every page, the logo alone. The card head keeps its title and the copy button, in the flow of the card, and the card's "Relate ran this" line
// stays (it is a proof, not a credit). The words "VEIL on" are written nowhere.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseUiPayload } from '../contracts/ui';
import { exampleFiles, WEB } from '../testing/contracts';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';

const payload = parseUiPayload(exampleFiles('ui').find((f) => f.name === 'cypher_block.json')!.data);
const html = () => renderToString(<GenUiPayload payload={payload} hub={createActionHub({ graph: null, base: payload.sync })} applySync={false} />);
const card = (h: string) => /<section[^>]*data-kind="cypher_block"[\s\S]*?<\/section>/.exec(h)?.[0] ?? '';
const css = readFileSync(join(WEB, 'src', 'genui', 'genui.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the Cypher card holds no Relate credit', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('on: no badge, no Relate image, no "powered by"; the head still holds the title and the copy button; no "VEIL on"', () => {
    const c = card(html());
    expect(c).toBeTruthy();
    expect(c).not.toMatch(/data-relate-badge|brand-credit|relate-lockup|data-relate-logo|powered by/i);
    const head = /<header[^>]*gu-card-head[\s\S]*?<\/header>/.exec(c)?.[0] ?? '';
    expect(head).toContain('data-control="copy"');
    expect(head.indexOf('</h3>')).toBeLessThan(head.indexOf('data-control="copy"'));
    expect(c.replace(/<[^>]*>/g, ' ')).not.toMatch(/VEIL[\s ]+on\b/i);
  });

  it('off: the same, no badge and no Relate image on the card', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const { GenUiPayload: G } = await import('./render');
    const { createActionHub: mk } = await import('./actions');
    const c = card(renderToString(<G payload={payload} hub={mk({ graph: null, base: payload.sync })} applySync={false} />));
    expect(c).toBeTruthy();
    expect(c).not.toMatch(/data-relate-badge|relate-lockup|<img/);
  });

  it('the card tools sit in the flow of the head (no position, inset, z-index or motion), and the card source does not import the credit piece', () => {
    const rules = [...css.matchAll(/([^{}]*\.gu-card-tools[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThanOrEqual(1);
    for (const r of rules) expect(r[2], r[1]).not.toMatch(/position|inset|top:|left:|right:|bottom:|z-index|animation|transition|transform|filter|opacity|shadow/);
    expect(/\.gu-card-tools\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/align-items:\s*center/);
    const src = readFileSync(join(WEB, 'src', 'genui', 'cypherBlock.tsx'), 'utf-8');
    expect(src).not.toMatch(/RelateLogo|PoweredBy|PARTNER_MARK|data-relate-badge|VEIL on/);
  });
});
