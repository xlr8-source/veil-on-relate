// RV26: the band chart's form is chosen by the width of its own list (a container query), and the chat thread never scrolls sideways.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const genui = strip(readFileSync(join(SRC, 'genui', 'genui.css'), 'utf-8'));
const chat = strip(readFileSync(join(SRC, 'chat', 'chat.css'), 'utf-8'));
const rule = (css: string, sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
const prop = (decl: string, name: string) => decl.match(new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`))?.[1]?.trim();

describe('RV26 band chart and thread CSS', () => {
  it('the bar list is a named inline-size container, and its text column can never be wider than the card (no max-content track)', () => {
    const bars = rule(genui, '.gu-bars');
    expect(prop(bars, 'container')).toMatch(/^gu-bars\s*\/\s*inline-size$/);
    expect(prop(bars, 'grid-template-columns')).not.toMatch(/max-content/);
  });

  it('in a narrow list the percent text has its own row under the bar, left aligned; nothing else moves', () => {
    const q = genui.match(/@container gu-bars \(max-width: ([\d.]+)rem\)\s*\{([\s\S]*?)\n\}/);
    expect(q, 'the narrow container query').not.toBeNull();
    expect(Number(q![1])).toBeGreaterThanOrEqual(24);
    const text = rule(q![2]!.replace(/\n {2}/g, '\n'), '.gu-bar-text');
    expect(prop(text, 'grid-column')).toBe('2 / -1');
    expect(prop(text, 'grid-row')).toBe('2');
    expect(prop(text, 'text-align')).toBe('left');
    const sels = [...q![2]!.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim());
    for (const s of sels) expect(s, 'only band chart rules in the query').toMatch(/^\.gu-bar/);
  });

  it('the thread scrolls up and down only: overflow-x is clip, so a card can never give it a sideways scrollbar', () => {
    const thread = rule(chat, '.chat-thread');
    expect(prop(thread, 'overflow-y')).toBe('auto');
    expect(prop(thread, 'overflow-x')).toBe('clip');
  });
});
