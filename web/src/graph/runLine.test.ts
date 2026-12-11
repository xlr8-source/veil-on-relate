// What is left of the graph's run line module (OWNER-963, owner #963): the line itself, a caption over the graph that said what picked the ids on screen, is gone,
// and so is its truth table (graphRunLine, lineFromCounts, the ringed sentence). That no caption is drawn is held by graphLine.test.tsx. What remains is the phases
// of Relate in this tab as the graph sees them, the Start button's label, and msText, the one way the pages say an engine time.
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import * as runLine from './runLine';
import { GRAPH_PHASES, START_LABEL, msText } from './runLine';

/** The owner's four phrases (scripts/check-wording.mjs BANNED_PHRASES, as modeHead.test.ts holds them). */
const BANNED = /\b(with\s+ai|without\s+ai|no\s+ai|ai\s+off)\b/i;

describe('runLine.ts keeps only the phases, the Start label and msText', () => {
  it('the caption composers are gone from the module and their words from the contract', () => {
    expect(Object.keys(runLine).sort()).toEqual(['GRAPH_PHASES', 'START_LABEL', 'msText']);
    expect(Object.keys(uiText.graph.run_line).sort()).toEqual(['start', 'under_1']);
  });

  it('the phases are the five the graph knows', () => {
    expect([...GRAPH_PHASES]).toEqual(['off', 'starting', 'ready', 'failed', 'declined']);
  });

  it('msText is the one rule for an engine time (R1-FIX-1203): whole ms with thousands, and "<1" for a time that rounds to 0', () => {
    expect([0, 0.2, 0.49].map(msText)).toEqual(['<1', '<1', '<1']);
    expect([0.5, 6.4, 151.6, 1234.4].map(msText)).toEqual(['1', '6', '152', '1,234']);
  });

  it('the Start button label passes the wording rules: no banned phrase, no "live", no em dash', () => {
    expect(START_LABEL).toBe('Start Relate in this tab');
    expect(START_LABEL).not.toMatch(BANNED);
    expect(START_LABEL).not.toMatch(/\blive\b/i);
    expect(START_LABEL).not.toContain('—');
  });
});
