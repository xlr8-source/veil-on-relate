// The S0 page stubs that are still stubs render nothing (Icon and JumpBar are real since INSIGHTS-LIFE, tested in life.test.tsx) (INSIGHTS-V2-BUILD-DESIGN sec 5.1): lanes B, C and D mount them now and the real bodies arrive later without touching the mount sites.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { CompanyGraph } from './CompanyGraph';
import { InsightsDeco } from './Deco';

describe('the S0 page stubs', () => {
  it('CompanyGraph and InsightsDeco each render nothing', () => {
    expect(renderToString(h(CompanyGraph, { selected: null, graph: null }))).toBe('');
    expect(renderToString(h(InsightsDeco, null))).toBe('');
  });
});
