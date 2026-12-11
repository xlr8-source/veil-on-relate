// Run with: node --test scripts/check-wording.test.mjs   (vitest only includes src/**, so this file uses node:test)
// WOA-WORDING (owner #381, Orbit): no visible string says "With AI", "Without AI", "no AI" or "AI off". The tabs read "Ask" / "Trace".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANNED_PHRASES, BANNED_REAL_DATA_RE, NOT_YET, PROMPT_FILE, REAL_DATA_ALLOWLIST, findBanned, findNotYet, loadPrompt, main, scanWording, SOURCE_FILES } from './check-wording.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');

function makeDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'cw-dist-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

function captureOutput(run) {
  const stdout = [], stderr = [];
  const oldLog = console.log, oldError = console.error;
  console.log = (...args) => stdout.push(args.join(' '));
  console.error = (...args) => stderr.push(args.join(' '));
  try { const result = run(); return { codes: Array.isArray(result) ? result : [result], stdout: stdout.join('\n'), stderr: stderr.join('\n') }; }
  finally { console.log = oldLog; console.error = oldError; }
}

test('the four phrases are the ones the owner named', () => {
  assert.deepEqual(BANNED_PHRASES, ['With AI', 'Without AI', 'no AI', 'AI off']);
});

test('findBanned: every phrase, in any case, with any run of spaces between the words', () => {
  for (const s of ['With AI', 'with ai', 'WITHOUT AI', 'Without\nAI', 'Questions, no AI', 'No AI.', 'the AI off switch', 'tabs:{ai:"With AI"}', 'With AI']) {
    assert.ok(findBanned(s).length > 0, `expected a hit in ${JSON.stringify(s)}`);
  }
});

test('findBanned: whole words only, and the true AI lines stay allowed', () => {
  const allowed = [
    'Ask', 'Trace', 'AI + Relate', 'AI + VEIL', 'Worked examples', 'The AI does not run here.',
    'Worked examples show what an AI answer looks like. Nothing on this tab calls the AI.',
    'The AI is switched off right now.', 'piano air', 'nominal', 'with aid', 'AI offers', 'casino AIs', 'withAI',
    'paste a registry or AI key',
  ];
  for (const s of allowed) assert.deepEqual(findBanned(s), [], `no hit expected in ${JSON.stringify(s)}`);
});

test('S0 real-data wording rule catches source names and claims, while keeping register vocabulary', () => {
  const sourceName = 'Companies' + ' House';
  const licenceMark = 'O' + 'GL';
  const licenceName = 'Open Government' + ' Licence';
  assert.ok(findBanned(`Source: ${sourceName}, ${licenceMark} v3.0.`).length >= 2);
  assert.ok(findBanned(licenceName).some((h) => /government/i.test(h.phrase)));
  assert.ok(findBanned('This is based on real cases.').some((h) => /based on real/i.test(h.phrase)));
  assert.ok(findBanned('A real example is shown here.').some((h) => /real\s+example/i.test(h.phrase)));
  assert.ok(findBanned('Inspired by real datasets.').some((h) => /inspired by/i.test(h.phrase)));
  assert.ok(findBanned('These are real companies and real people.').length >= 2);
  assert.deepEqual(findBanned('Persons with significant control; PSC statement; 25 to 50 percent.'), []);
  assert.ok(BANNED_REAL_DATA_RE instanceof RegExp);
});

// Orbit (19 Nov, call 3): no claim before it is true. Trace shows one fixed query per question today, so no visible string says
// "every step" until WOA-STORY lands it in its own slice, with its own test that every step has its Cypher (then its line leaves NOT_YET).
test('the claims that wait for their slice: "every step" waits for WOA-STORY', () => {
  assert.deepEqual(NOT_YET, [{ phrase: 'every step', until: 'WOA-STORY' }]);
});

test('findNotYet: "every step" in any case and spacing, whole words only', () => {
  for (const s of ['Trace shows the Cypher of every step.', 'EVERY STEP', 'every\n  step', 'x="...of every step."']) {
    assert.deepEqual(findNotYet(s).map((h) => h.until), ['WOA-STORY'], `expected a hit in ${JSON.stringify(s)}`);
  }
  for (const s of ['Trace shows the fixed Cypher query for each question.', 'everystep', 'every steps', 'every stepping', 'each step']) {
    assert.deepEqual(findNotYet(s), [], `no hit expected in ${JSON.stringify(s)}`);
  }
});

test('scanWording: "every step" in a built file or a source file fails and names the slice it waits for', () => {
  const dist = makeDir({ 'assets/main-AAAAAAAA.js': 'const S={cypherNotice:"Typed Cypher does not run here. Trace shows the Cypher of every step."};' });
  const files = makeDir({ 'README.md': 'Trace shows every step.' });
  try {
    const r = scanWording({ dists: [dist], files: [join(files, 'README.md')] });
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 2, r.errors.join('\n'));
    assert.ok(r.errors.some((e) => /assets\/main-AAAAAAAA\.js/.test(e) && /"every step"/.test(e) && /WOA-STORY/.test(e)), r.errors.join('\n'));
    assert.ok(r.errors.some((e) => /README\.md/.test(e) && /WOA-STORY/.test(e)), r.errors.join('\n'));
  } finally {
    cleanup(dist);
    cleanup(files);
  }
});

test('scanWording: a hit in a built file fails with the file, the phrase and the text around it', () => {
  const dist = makeDir({ 'index.html': '<p>ok</p>', 'assets/main-AAAAAAAA.js': 'const t={tabs:{ai:"Ask",relate:"Without AI"}};' });
  try {
    const r = scanWording({ dists: [dist], files: [] });
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /assets\/main-AAAAAAAA\.js/);
    assert.match(r.errors[0], /"Without AI"/);
  } finally {
    cleanup(dist);
  }
});

test('scanWording: a clean dist and clean files pass; binary files are not read as text', () => {
  const dist = makeDir({ 'index.html': '<p>Ask or Trace</p>', 'assets/a-AAAAAAAA.js': 'x="Trace"', 'assets/img.webp': Buffer.from('RIFF....With AI') });
  const files = makeDir({ 'ui_text.json': '{"label":"Fixed queries"}', 'README.md': 'the Trace tab' });
  try {
    const r = scanWording({ dists: [dist], files: [join(files, 'ui_text.json'), join(files, 'README.md')] });
    assert.deepEqual(r.errors, []);
    assert.equal(r.ok, true);
    assert.equal(r.scanned, 4);
  } finally {
    cleanup(dist);
    cleanup(files);
  }
});

test('scanWording: a hit in a named source file fails, and a missing dist fails (it never quietly checks nothing)', () => {
  const files = makeDir({ 'README.md': 'The site runs\nwith AI.' });
  try {
    const r = scanWording({ dists: [join(files, 'no-such-dist')], files: [join(files, 'README.md')] });
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => /README\.md/.test(e) && /with\s+AI/i.test(e)), r.errors.join('\n'));
    assert.ok(r.errors.some((e) => /not built/.test(e)), r.errors.join('\n'));
  } finally {
    cleanup(files);
  }
});

test('the command line exits 1 on a hit and 0 on a clean dist', () => {
  const bad = makeDir({ 'a.js': 'x="AI off"' });
  const good = makeDir({ 'a.js': 'x="Trace"' });
  try {
    const lines = captureOutput(() => [main(['--dist', bad]), main(['--dist', good])]);
    assert.deepEqual(lines.codes, [1, 0]);
    assert.match(lines.stdout, /check-wording: FAIL/);
    assert.match(lines.stdout, /check-wording: PASS/);
  } finally {
    cleanup(bad);
    cleanup(good);
  }
});

test('the source files read are contracts/ui_text.json and README.md, and both exist', () => {
  const rel = SOURCE_FILES.map((f) => f.slice(resolve(WEB, '..').length + 1));
  for (const expected of ['contracts/ui_text.json', 'README.md', 'pyproject.toml', 'Makefile', '.env.example', 'src/ubograph/data/countries.json', 'src/ubograph/countries.py', 'contracts/snapshot.schema.json', 'tools/check_secrets.py']) assert.ok(rel.includes(expected), expected);
  assert.ok(rel.some((f) => f.startsWith('web/public/')));
  for (const f of SOURCE_FILES) assert.ok(existsSync(f), f);
});

test('only the exact FCDO attribution in its named source files is allowlisted', () => {
  assert.deepEqual(REAL_DATA_ALLOWLIST.get('src/ubograph/data/countries.json'), ['Contains public sector information licensed under the Open Government Licence v3.0']);
  assert.deepEqual(REAL_DATA_ALLOWLIST.get('src/ubograph/countries.py'), REAL_DATA_ALLOWLIST.get('src/ubograph/data/countries.json'));
  assert.deepEqual(REAL_DATA_ALLOWLIST.get('contracts/snapshot.schema.json'), REAL_DATA_ALLOWLIST.get('src/ubograph/data/countries.json'));
  assert.deepEqual(REAL_DATA_ALLOWLIST.get('README.md'), ['Country names: FCDO list, Open Government Licence v3.0.']);
  const dist = makeDir({ 'index.html': '<p>Country names: FCDO list, Open Government Licence v3.0.</p>' });
  try {
    const r = scanWording({ dists: [dist], files: [join(WEB, '..', 'README.md')] });
    assert.ok(r.errors.some((e) => /index\.html/.test(e)), 'the attribution is never allowed in a built page');
  } finally { cleanup(dist); }
});

test('contracts/ui_text.json and README.md hold none of the four phrases, and no claim that waits for its slice', () => {
  const r = scanWording({ dists: [], files: SOURCE_FILES });
  assert.deepEqual(r.errors, []);
});

for (const name of ['dist-site', 'dist-public']) {
  const dist = join(WEB, name);
  test(`today's ${name} holds none of the four phrases, and no claim that waits for its slice`, { skip: existsSync(dist) ? false : `${name} is not built; build it first (make web-build, make web-public)` }, () => {
    const r = scanWording({ dists: [dist], files: [] });
    assert.deepEqual(r.errors, []);
    assert.ok(r.scanned > 0);
  });
}

// WOA-WORDING reconcile (review SHOULD-1): make web-hosted now runs the gate on the hosted build, which bundles the model's prompt
// (contracts/agent/chat.json). The browser holds it only to hash it (prompt_version); the door Worker sends its own copy to the model. It is
// never shown, and the WOA-WORDING review left it out of the visible-word rule (3b).
// WOA-WORDING fix2 (re-check RC-SHOULD-1): only the WHOLE prompt is skipped, as one unit, with real or JSON-escaped newlines, and at most one
// copy per dist. One of its lines on its own is visible text like any other: with words before or after it, alone, in index.html, or a part.
const realPrompt = () => loadPrompt().prompt;
const BANNED_PROMPT_LINE = 'The former With AI tab label appears only in this test fixture.';
function makePromptFile(prompt) {
  const dir = makeDir({ 'chat.json': JSON.stringify({ prompt }) });
  return { dir, file: join(dir, 'chat.json') };
}
function promptFixture(t) {
  const prompt = `${realPrompt()}\n${BANNED_PROMPT_LINE}`;
  const { dir, file } = makePromptFile(prompt);
  t.after(() => cleanup(dir));
  return { prompt, promptFile: file };
}
test('loadPrompt: reads the real prompt and identifies long banned lines in a fixture copy', (t) => {
  assert.ok(PROMPT_FILE.endsWith(join('contracts', 'agent', 'chat.json')));
  const real = loadPrompt();
  assert.deepEqual(real.errors, []);
  assert.ok(real.prompt.length > 1000 && real.prompt.includes('\n'));
  const { prompt, promptFile } = promptFixture(t);
  const p = loadPrompt(promptFile);
  assert.deepEqual(p.errors, []);
  assert.equal(p.prompt, prompt);
  assert.ok(p.prompt.length > 1000 && p.prompt.includes('\n'));
  assert.ok(p.lines.length >= 1);
  assert.ok(p.lines.includes(BANNED_PROMPT_LINE));
  for (const l of p.lines) {
    assert.ok(p.prompt.includes(l));
    assert.ok(findBanned(l).length > 0, l);
    assert.ok(l.length >= 40, l);
  }
});
test('scanWording: the whole prompt in a built file is skipped as one copy, with real or JSON-escaped newlines; any other hit still fails', (t) => {
  const { prompt, promptFile } = promptFixture(t);
  for (const body of [`const p=\`${prompt}\`;`, `const p=${JSON.stringify(prompt)};`]) {
    const dist = makeDir({ 'assets/hosted-AAAAAAAA.js': body });
    try {
      const r = scanWording({ dists: [dist], files: [], promptFile });
      assert.deepEqual([r.ok, r.errors, r.promptSkipped], [true, [], 1]);
    } finally {
      cleanup(dist);
    }
  }
  const dirty = makeDir({ 'assets/hosted-AAAAAAAA.js': `const p=\`${prompt}\`;const t="With AI";` });
  try {
    const r = scanWording({ dists: [dirty], files: [], promptFile });
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /t="With AI"/);
  } finally {
    cleanup(dirty);
  }
});
test('scanWording: a prompt line on its own is not the prompt: before or after other words, alone, in index.html, or a part, each fails beside the fixture prompt', (t) => {
  const { prompt, promptFile } = promptFixture(t);
  const line = BANNED_PROMPT_LINE;
  const smuggles = {
    'line then words': { 'assets/main-AAAAAAAA.js': `x="${line} Pick one below, or switch to Trace."` },
    'words then line': { 'assets/main-AAAAAAAA.js': `x="Hello. ${line}"` },
    'line alone': { 'assets/main-AAAAAAAA.js': `x="${line}"` },
    'line in index.html': { 'index.html': `<p>${line}</p>` },
    'a part of the line': { 'assets/main-AAAAAAAA.js': `x="${line.slice(0, line.length - 5)}"` },
  };
  for (const [name, files] of Object.entries(smuggles)) {
    const dist = makeDir({ 'assets/hosted-BBBBBBBB.js': `const p=\`${prompt}\`;`, ...files });
    try {
      const r = scanWording({ dists: [dist], files: [], promptFile });
      assert.equal(r.ok, false, name);
      assert.equal(r.errors.length, 1, `${name}: ${r.errors.join('\n')}`);
      assert.equal(r.promptSkipped, 1, name);
    } finally {
      cleanup(dist);
    }
  }
});
test('scanWording: a dist that holds the prompt more than once fails (only the hosted chunk holds it), and a source file never skips it', (t) => {
  const { prompt, promptFile } = promptFixture(t);
  const dist = makeDir({ 'assets/hosted-AAAAAAAA.js': `const p=\`${prompt}\`;`, 'assets/main-AAAAAAAA.js': `const q=${JSON.stringify(prompt)};` });
  const files = makeDir({ 'README.md': prompt });
  try {
    const r = scanWording({ dists: [dist], files: [join(files, 'README.md')], promptFile });
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => /holds the model's prompt 2 times/.test(e)), r.errors.join('\n'));
    assert.ok(r.errors.some((e) => /README\.md/.test(e) && /With AI/.test(e)), r.errors.join('\n'));
    assert.equal(r.promptSkipped, 2);
  } finally {
    cleanup(dist);
    cleanup(files);
  }
});
test('the command line prints how many copies of the prompt it skipped: 1 for one copy, none for a dist without it', () => {
  const one = makeDir({ 'assets/hosted-AAAAAAAA.js': `const p=\`${realPrompt()}\`;` });
  const none = makeDir({ 'a.js': 'x="Trace"' });
  try {
    const a = captureOutput(() => main(['--dist', one]));
    assert.deepEqual(a.codes, [0]);
    assert.match(a.stdout, /check-wording: 1 copy of the model's prompt skipped in built files \(contracts\/agent\/chat\.json, whole, never shown\)/);
    const b = captureOutput(() => main(['--dist', none]));
    assert.deepEqual(b.codes, [0]);
    assert.doesNotMatch(b.stdout, /prompt skipped/);
  } finally {
    cleanup(one);
    cleanup(none);
  }
});
test('a short banned prompt line ends in a FAIL line and exit 1, never a stack trace; nothing is skipped then', () => {
  const short = makePromptFile('Be the With AI helper.\nScope: UK companies only, as the tools return them.');
  const dist = makeDir({ 'assets/hosted-AAAAAAAA.js': 'const p=`Be the With AI helper.\nScope: UK companies only, as the tools return them.`;' });
  try {
    const p = loadPrompt(short.file);
    assert.equal(p.errors.length, 1);
    assert.match(p.errors[0], /too short to skip/);
    const r = scanWording({ dists: [dist], files: [], promptFile: short.file });
    assert.equal(r.ok, false);
    assert.equal(r.promptSkipped, 0);
    const c = captureOutput(() => main(['--prompt', short.file, '--dist', dist]));
    assert.deepEqual(c.codes, [1]);
    assert.match(c.stderr, /^FAIL .*too short to skip/m);
    assert.doesNotMatch(c.stderr, /\n\s+at /);
    assert.match(c.stdout, /check-wording: FAIL/);
  } finally {
    cleanup(short.dir);
    cleanup(dist);
  }
});
