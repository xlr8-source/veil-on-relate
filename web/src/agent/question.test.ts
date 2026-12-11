// The question the tab sends must be the same text Python would make (contracts/question_vectors.json, src/ubograph/names.py).
import { describe, expect, it } from 'vitest';
import vectors from '../../../contracts/question_vectors.json';
import { MAX_QUESTION_CODEPOINTS, QuestionError, normalizeQuestion } from './question';

const cases = (vectors as { cases: { name: string; input: string; output?: string; error?: boolean }[] }).cases;

describe('normalizeQuestion (shared vectors)', () => {
  it('reads the vectors, with both answers and errors', () => {
    expect(cases.filter((c) => c.error).length).toBeGreaterThan(2);
    expect(cases.filter((c) => !c.error).length).toBeGreaterThan(8);
  });
  for (const c of cases) {
    it(c.name, () => {
      if (c.error) expect(() => normalizeQuestion(c.input)).toThrow(QuestionError);
      else expect(normalizeQuestion(c.input)).toBe(c.output);
    });
  }
  it('counts code points, not UTF-16 units: 300 astral characters pass', () => {
    expect(MAX_QUESTION_CODEPOINTS).toBe(300);
    expect(normalizeQuestion('\u{1F600}'.repeat(300))).toBe('\u{1F600}'.repeat(300));
  });
  it('a non-string is an error, never a crash', () => {
    expect(() => normalizeQuestion(42 as unknown as string)).toThrow(QuestionError);
  });
});
