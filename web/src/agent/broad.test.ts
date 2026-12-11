// OWNER-1036 B: which questions are broad ("tell me everything about X"), in English and French, and which near-misses are not.
import { describe, expect, it } from 'vitest';
import { broadSubject, isBroad, normalizeQuestion } from './question';

const BROAD = [
  // English
  'tell me everything I need to know about Lark Labs Limited',
  'Tell me everything about Lark Labs Ltd',
  'tell me all about Lark Labs',
  'Everything about Lark Labs Ltd',
  'everything I need to know about Lark Labs Ltd',
  'Give me an overview of Lark Labs Ltd',
  'overview of Lark Labs',
  'What should I know about Lark Labs Ltd?',
  'what do I need to know about lark labs',
  'Brief me on Lark Labs Ltd',
  'Give me the full profile of Lark Labs Ltd',
  'give me the full picture of Lark Labs',
  'Please tell me everything about Lark Labs Ltd',
  'Can you give me an overview of Lark Labs?',
  // the visitor asks the page's AI what it knows (Opus review RISK-3)
  'Tell me everything you know about Lark Labs Ltd',
  'What do you know about Lark Labs Ltd?',
  'What can you tell me about Lark Labs Ltd?',
  // French
  'Dis-moi tout sur Lark Labs Ltd',
  'Dites-moi tout sur Lark Labs',
  'Tout ce que je dois savoir sur Lark Labs Ltd',
  'Que dois-je savoir sur Lark Labs ?',
  'Qu’est-ce que je dois savoir sur Lark Labs Ltd ?',
  'Donne-moi un aperçu de Lark Labs Ltd',
  'Vue d’ensemble de Lark Labs Ltd',
  'Profil de Lark Labs Ltd',
  'Dis-moi tout ce que tu sais sur Lark Labs Ltd',
  'Que sais-tu de Lark Labs Ltd ?',
];

const NOT_BROAD = [
  'Who owns Lark Labs Ltd?',
  'Who controls Brindle Property Ltd?',
  'Tell me who owns Lark Labs Ltd',
  'Tell me about the ownership loops',
  'List everything Lark Labs holds',
  'Does everything in the graph have an owner?',
  'Everything is fine',
  'Which companies are held from outside the UK?',
  'What should I do about Lark Labs Ltd?',
  'Which companies have a profile like Lark Labs Ltd?',
  'Show the overview chart',
  'hello',
  'Qui détient Lark Labs Ltd ?',
  'Combien de sociétés y a-t-il au total ?',
  'Tout le monde détient-il Lark Labs ?',
];

describe('isBroad', () => {
  it.each(BROAD)('is true for %s', (q) => {
    expect(isBroad(q)).toBe(true);
  });
  it.each(BROAD)('is still true once the loop has normalised %s', (q) => {
    expect(isBroad(normalizeQuestion(q))).toBe(true);
  });
  it.each(NOT_BROAD)('is false for the near-miss %s', (q) => {
    expect(isBroad(q)).toBe(false);
  });
});

// the words after the matched phrase: what the page compares with the found company's name (profile.ts profileCompany)
describe('broadSubject', () => {
  it.each([
    ['Tell me everything about Lark Labs Ltd', 'Lark Labs Ltd'],
    ['tell me everything I need to know about Lark Labs Limited, please?', 'Lark Labs Limited'],
    ['What do you know about Lark Labs Ltd?!', 'Lark Labs Ltd'],
    ['Que sais-tu de Lark Labs Ltd ?', 'Lark Labs Ltd'],
    ['Tell me everything about the links between Lark Labs and Pine Health', 'the links between Lark Labs and Pine Health'],
    ['Who owns Lark Labs? I want to know everything about its owners', 'its owners'],
  ])('%s -> %s', (q, subject) => {
    expect(broadSubject(q)).toBe(subject);
  });
  it('is null for a question that is not broad', () => {
    expect(broadSubject('Who owns Lark Labs Ltd?')).toBeNull();
  });
});
