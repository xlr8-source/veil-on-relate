// Orbit FX0 MUST-2 wording (19 Nov): both replay files are hand-written fixtures (model "fixture", 0 tokens). While any replay is one,
// no user-facing string may say or imply that the AI produced it: no "recorded runs", "runs of the AI", "AI runs" or "recorded examples".
// The With AI tab plays "worked examples". Those words come back only when real runs replace the fixtures, with date and model in the line;
// then the replays are no fixtures and this guard lets them through. "Recorded" about Relate query runs (the snapshot's real timings) is true
// and is not caught: only the AI-run phrasings are.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { createFixtureBackend, demoExamplesFor } from '../backend/fixture';
import recorded from '../fixtures/demo-recorded.json';
import { BYOD } from '../byod/strings';
import { T } from '../genui/strings';
import { L } from '../pages/shared/layoutStrings';
import { P } from '../pages/shared/strings';
import { REPO } from '../testing/contracts';
import * as chatStrings from './strings';
import { KEY_GATE, RECORDED_LABEL, RECORDED_PLAIN, S } from './strings';

// FX0f (review2 SHOULD-3, M6): also the "played back" phrasings, "replayed", and "answers of/from the AI".
const AI_RUN = new RegExp([
  String.raw`\brecorded\s+(?:AI\s+)?(?:runs?|examples?|answers?)\b`, String.raw`\bruns?\s+of\s+the\s+AI\b`, String.raw`\bAI\s+runs?\b`,
  String.raw`\brecorded\s+AI\b`, String.raw`\bplayed\s+back\b`, String.raw`\breplayed\b`, String.raw`\banswers?\s+(?:of|from)\s+the\s+AI\b`,
].join('|'), 'i');

// FX0f (review2 SHOULD-3, M7): every strings module in src (chat, genui, graph, home-hero, pages, relate, and any added later), every export.
// Keys are relative to this folder ("./strings.ts", "../relate/strings.ts"): named here from src ("chat/strings.ts", "relate/strings.ts").
const STRING_MODULES = Object.fromEntries(
  Object.entries(import.meta.glob<Record<string, unknown>>('../**/{strings,layoutStrings}.ts', { eager: true })).map(([k, m]) => [posix.normalize(`chat/${k}`), m]),
);

function leaves(x: unknown, path: string, out: [string, string][]): [string, string][] {
  if (typeof x === 'string') out.push([path, x]);
  else if (Array.isArray(x)) x.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) leaves(v, `${path}.${k}`, out);
  return out;
}

/**
 * Every string a page can show: every export of the chat's strings (S and any panel header table beside it, such as MODE-PANELS' AI_HEAD),
 * the cards', the pages', the contract's, and the README a judge reads first.
 */
function pageStrings(): [string, string][] {
  const out: [string, string][] = [];
  leaves(chatStrings, 'chat', out);
  leaves(T, 'genui', out);
  leaves(P, 'pages', out);
  leaves(L, 'layout', out);
  for (const [file, mod] of Object.entries(STRING_MODULES)) leaves(mod, file, out);
  leaves(uiText, 'ui_text', out);
  readFileSync(join(REPO, 'README.md'), 'utf8').split('\n').forEach((line, i) => out.push([`README.md:${i + 1}`, line]));
  return out;
}

// OWNER-1034 part B: the recorded answers are real recordings of the model on the demo store (src/fixtures/demo-recorded.json names the model and the date),
// not hand-written fixtures, so the owner's words for them may say "recorded answer". Exactly those words, and only while the file names a model and a date: every
// other string, and every word about the hand-written replays (Brindle, the refused example), stays under the guard below.
const REAL_RECORDINGS = [S.recordedHeading, RECORDED_LABEL, RECORDED_PLAIN, BYOD.aiNote];   // the last is the note shown with a file open: the recorded answers are the demo's
const realRecordings = () => Boolean(recorded.recorded.model) && /^\d{4}-\d{2}-\d{2}$/.test(recorded.recorded.date) && recorded.items.length > 0 && recorded.items.every((i) => /^(?:C0[12]|S0[1-9])$/.test(i.turn.id));

async function fixtureReplays(): Promise<string[]> {
  const b = createFixtureBackend({ dataset: 'demo' });
  const hand: string[] = [];
  for (const item of demoExamplesFor(await b.health())!.items) {
    const run = await b.replay(item.id);
    const u = run.replay.usage;
    if (run.replay.model === 'fixture' || u.input_tokens + u.output_tokens === 0) hand.push(item.id);
  }
  return hand;
}

describe('worked examples, not AI runs (Orbit FX0 MUST-2)', () => {
  it('the premise: every replay this build plays is a hand-written fixture (model "fixture", no tokens)', async () => {
    expect((await fixtureReplays()).length).toBe((await createFixtureBackend().replays()).items.length);
  });

  it('while a replay is a fixture, no page string, contract string or README line says recorded or AI runs', async () => {
    if ((await fixtureReplays()).length === 0) return; // real runs replaced them: the words may come back, with date and model
    const exempt = realRecordings() ? REAL_RECORDINGS : [];
    const bad = pageStrings().filter(([, s]) => AI_RUN.test(s) && !exempt.includes(s)).map(([p, s]) => `${p}: ${s}`);
    expect(bad).toEqual([]);
  });

  // OWNER-1034 B: the exemption is those four strings and no more: the guard still bites on the words it was written for, and on any other line that says "recorded answer".
  it('the ten real recordings are let through by their exact words only, and only while their file names a model and a date', () => {
    expect(realRecordings()).toBe(true);
    expect(REAL_RECORDINGS).toEqual(['Recorded answers', 'a recorded answer; add your own API key to ask your own question', 'a recorded answer',
      'Trace runs on your file. The worked examples and recorded answers in Ask are from the demo.']);
    for (const w of REAL_RECORDINGS) expect(AI_RUN.test(w), w).toBe(true);   // the pattern does match them: the exemption, not the pattern, lets them through
    const quoted = pageStrings().filter(([, s]) => AI_RUN.test(s)).map(([, s]) => s);
    expect([...new Set(quoted)].sort()).toEqual([...REAL_RECORDINGS].sort());
    expect(recorded.recorded.model).toBe('claude-haiku-5-5');
    for (const stillBanned of ['Pick a recorded answer below.', 'The worked example is a recorded answer of the AI, played back.', 'Recorded AI runs']) {
      expect(REAL_RECORDINGS.includes(stillBanned), stillBanned).toBe(false);
      expect(AI_RUN.test(stillBanned), stillBanned).toBe(true);
    }
  });

  it('the guard bites: the old lines are caught, the Relate timings ("recorded when this snapshot was built") are not', () => {
    for (const old of [
      'These are recorded runs of the AI on an earlier small example set, not on this demo data.', 'Recorded examples', 'Recorded example',
      'Recorded AI runs', 'Earlier runs of the AI, played back here.', 'With AI tab plays recorded runs.', 'Pick a recorded example below.',
      'That question is not one of the recorded runs.',
      // FX0f (M6): the phrasings the first guard let through
      'Earlier answers of the AI, played back here.', 'Answers from the AI, replayed on this page.', 'Played back from an earlier run.',
    ]) expect(AI_RUN.test(old), old).toBe(true);
    for (const fine of ['Recorded when this snapshot was built: Relate 1.0.1 returned 3 rows in 12 ms.', 'No source recorded', 'the recorded Relate rows', 'Worked examples', 'Pick one to see how Ask answers.']) {
      expect(AI_RUN.test(fine), fine).toBe(false);
    }
  });

  // OWNER-1013 (owner #1013): "The AI does not run here." and "Nothing on this tab calls the AI." were true and read as if the product were fake.
  // No page string, contract string or README line says either again; the no-key panel says what to do (use your own AI key) and what the examples are.
  it('no page string, contract string or README line says the AI does not run here or that nothing calls it (owner #1013)', () => {
    const SAYS_FAKE = /\bAI does not run here\b|\bdoes not run here\b|\bnothing (?:on this tab )?calls the AI\b|\bcalls the AI\b/i;
    const bad = pageStrings().filter(([, s]) => SAYS_FAKE.test(s)).map(([p, s]) => `${p}: ${s}`);
    expect(bad).toEqual([]);
    // the guard bites on the lines it was written for
    for (const old of ['The AI does not run here.', 'Nothing on this tab calls the AI.', 'Typed Cypher does not run here. Trace shows the fixed Cypher query for each question.']) expect(SAYS_FAKE.test(old), old).toBe(true);
    for (const fine of ['Pick one to see how Ask answers.', 'Use your own AI key to ask your own questions.', 'Worked examples show what an AI answer looks like.', 'Trace runs on your file. Ask shows examples from the demo.', BYOD.aiNote]) expect(SAYS_FAKE.test(fine), fine).toBe(false);
  });

  it('the guard reads every strings module in src, the relate, graph and home-hero ones among them (FX0f, M7)', () => {
    const files = Object.keys(STRING_MODULES).sort();
    for (const want of ['chat/strings.ts', 'genui/strings.ts', 'graph/strings.ts', 'home-hero/strings.ts', 'pages/shared/strings.ts',
      'pages/shared/layoutStrings.ts', 'relate/strings.ts']) expect(files, want).toContain(want);
    const read = new Set(pageStrings().map(([p]) => p.split('.ts')[0]));
    for (const f of files) expect(read.has(f.replace(/\.ts$/, '')), f).toBe(true);
  });

  it('the band and the empty thread\'s welcome never say the same sentence (FX0 review2 SHOULD-2, Orbit)', () => {
    const sentences = (t: string) => t.split(/(?<=[.?!])\s+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const band = sentences(`${chatStrings.AI_HEAD.replay.label}. ${chatStrings.AI_HEAD.replay.line}`);
    for (const w of sentences(S.noAiWelcome)) expect(band, w).not.toContain(w);
    expect(chatStrings.AI_HEAD.replay.line).not.toBe(S.noAiWelcome);
  });

  it('the With AI words are Orbit\'s', () => {
    expect(S.examplesLabel).toBe('Worked examples');
    expect(S.exampleKicker).toBe('Worked example');
    expect(S.noAiWelcome).toContain('Worked examples show what an AI answer looks like.');
    expect(chatStrings.AI_HEAD.replay).toEqual({ label: 'Worked examples', line: 'Pick one to see how Ask answers.' });
    expect(S.noAiNotice).toContain('That question is not one of the worked examples.');
    for (const [p, s] of pageStrings()) expect(s, p).not.toMatch(/arrive with Relate in your tab/i);
  });

  // The welcome line hands the same two things to the key card under it (P10): noKeyCard.test.tsx pins Trace, Insights and the README commands there.
  // AI-KEY-954 (owner #954, #955): the key is added in the page now ("Add your AI key"), so the notice points there, not to a terminal.
  // FIX1 (review P2-2): the key clause is its own string, added by the panel only where a key can be added (a hosted build says no word of a key).
  it('noAiNotice says where to go without a key; the key clause is KEY_GATE.askOwn, and the base notice names no key', () => {
    expect(KEY_GATE.askOwn).toBe('Add your AI key to ask your own questions.');
    expect(S.noAiNotice).toContain('switch to Trace, or open Insights.');
    expect(S.noAiNotice).not.toMatch(/key/i);
  });
});
