// DataNotice (PAGES-P2u): the data notice and the corrections line, read by ui_text key. No sentence is typed in the component.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import uiText from '../../../../../contracts/ui_text.json';
import { WEB } from '../../../testing/contracts';
import { CorrectionsLine, DataNotice } from './DataNotice';

const textOf = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const A = uiText.analytics;
/** A fixture number for the typed component props. */
const FIXTURE_COMPANIES = 4000;

describe('DataNotice', () => {
  it('the snapshot notice repeats the approved long fictional-data label', () => {
    const h = renderToString(<DataNotice kind="snapshot" companies={FIXTURE_COMPANIES} pscDate="1 November 2026" companiesDate="2 November 2026" />);
    expect(textOf(h)).toBe(uiText.data_label.long);
    expect(h).not.toMatch(/[{}]/);
    expect(h).toContain('data-notice="snapshot"');
    expect(h).toContain('role="note"');
  });
  it('the notice does not turn a count prop into a claim about this invented world', () => {
    for (const [n, shown] of [[1, '1'], [48213, '48,213'], [1234567, '1,234,567']] as const) {
      const t = textOf(renderToString(<DataNotice kind="snapshot" companies={n} pscDate="d1" companiesDate="d2" />));
      expect(t).toBe(uiText.data_label.long);
      expect(t).not.toContain(shown);
    }
  });
  it('snapshot copy stays the same for every numeric count prop', () => {
    for (const bad of [0, -3, 2.5, Number.NaN]) {
      expect(textOf(renderToString(<DataNotice kind="snapshot" companies={bad} pscDate="d1" companiesDate="d2" />))).toBe(uiText.data_label.long);
    }
  });
  it('the component and the test kit hold no typed company count', () => {
    for (const f of ['DataNotice.tsx', 'testkit.ts']) {
      const src = readFileSync(join(WEB, 'src/pages/shared/analytics', f), 'utf-8').replace(/\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/\b\d{1,3}(,\d{3})+\b|\b\d{4,}\b/);
    }
  });
  it('the fictional demo: the contract demo line, nothing about the register', () => {
    const h = renderToString(<DataNotice kind="demo" />);
    expect(textOf(h)).toBe(uiText.data_label.short);
    expect(h).toContain('data-notice="demo"');
  });
});

describe('CorrectionsLine', () => {
  it('prints the contract corrections line, word for word', () => {
    const h = renderToString(<CorrectionsLine repoUrl={null} />);
    expect(textOf(h)).toBe(uiText.corrections_line);
    expect(h).not.toContain('<a');
  });
  it('adds the private report link only when the repository address is known', () => {
    const h = renderToString(<CorrectionsLine repoUrl="https://example.invalid/repo/" />);
    expect(h).toContain(`href="${uiText.corrections_link.replace('{repo_url}', 'https://example.invalid/repo')}"`);
    expect(h).toContain('rel="noopener noreferrer"');
  });
});
