// TRAIN-B-GATE-FIX1: main.tsx loads backend/keyDoor.ts in the page's first chunk, so the notice card it draws lives apart from the answer drawing: nothing here
// may lead to answer.ts, present.ts or bind.ts (the live Ask path is the byok chunk, loaded only with a saved key).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noticeStep } from './notice';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const imported = (src: string): string[] => [...src.matchAll(/^import (?!type\b)[^\n]*? from '([^']+)'/gm)].map((m) => m[1]!);

describe('notice.ts stays out of the first chunk\'s way', () => {
  it('imports only the words (ui_text.json, strings.ts), no answer drawing and no binder', () => {
    expect(imported(read('./notice.ts')).sort()).toEqual(['../../../contracts/ui_text.json', './strings']);
  });
  it('keyDoor.ts takes its notice from notice.ts, not from answer.ts', () => {
    const door = imported(read('../backend/keyDoor.ts'));
    expect(door).toContain('../agent/notice');
    expect(door.filter((m) => /agent\/(answer|present|bind|loop)\b/.test(m))).toEqual([]);
  });
  it('still draws the one notice card', () => {
    expect(noticeStep('budget_exhausted').ui.components).toHaveLength(1);
  });
});
