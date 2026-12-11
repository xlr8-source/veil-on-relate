// Wording gate (WOA-WORDING, owner #381 and Orbit, 19 Nov): no visible string says "With AI", "Without AI", "no AI" or "AI off",
// nor a claim that waits for its slice (NOT_YET below; Orbit call 3).
// The two ways to explore read "Ask" / "Trace" (WITHOUT-AI-DESIGN sec 4, option B). The code ids ai / relate and ?mode= stay, and so do
// internal docs and code comments; the built site has no comments, so every hit in a dist is a string a visitor can meet.
//   node scripts/check-wording.mjs                     reads dist-site and dist-public (both must be built), contracts/ui_text.json, README.md
//   node scripts/check-wording.mjs --dist <dir> ...    reads only the named dists, plus the same two files
//   --prompt <file>                                    reads the model's prompt from <file> (tests only; default contracts/agent/chat.json)
// Case-insensitive, whole words, any run of white space between the two words. Exit 1 on any hit or on a dist that is not built.
// One thing in a dist is not visible text: the model's prompt (contracts/agent/chat.json). The hosted build bundles it only to hash it (the
// browser sends prompt_version; the door Worker sends its own copy to the model). The whole prompt, as one unit, is taken out of each built
// file before the scan, at most one copy per dist (loadPrompt below); one of its lines on its own is scanned like any other text.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const ROOT = resolve(WEB, '..');

/** The owner's four phrases, as he named them. */
export const BANNED_PHRASES = ['With AI', 'Without AI', 'no AI', 'AI off'];
const BANNED_RE = new RegExp(`\\b(?:${BANNED_PHRASES.map((p) => p.split(' ').join('\\s+')).join('|')})\\b`, 'gi');
/** S0 fictional-data truth rule: these claims and source names cannot ship in visible text. */
export const BANNED_REAL_DATA_RE = /companies\s+house|\bOGL\b|open\s+government\s+licen|based\s+on\s+real|real\s+(?:cases|companies|people|example)|inspired\s+by/gi;

/** One exact third-party country-list attribution, accepted only in its named source file. */
export const REAL_DATA_ALLOWLIST = new Map([
  ['README.md', ['Country names: FCDO list, Open Government Licence v3.0.']],
  ['src/ubograph/data/countries.json', ['Contains public sector information licensed under the Open Government Licence v3.0']],
  ['src/ubograph/countries.py', ['Contains public sector information licensed under the Open Government Licence v3.0']],
  ['contracts/snapshot.schema.json', ['Contains public sector information licensed under the Open Government Licence v3.0']],
  ['tools/check_secrets.py', ['Companies House style API key']],
]);

/**
 * Claims that are not true yet, each with the slice that makes it true (Orbit, 19 Nov, call 3: no claim before it is true). Today
 * Trace shows one fixed query per question, so no visible string says "every step". A line leaves this list only in its own slice, together
 * with that slice's test that the claim holds (WOA-STORY: a test that every step has its Cypher).
 */
export const NOT_YET = [{ phrase: 'every step', until: 'WOA-STORY' }];
const NOT_YET_RE = NOT_YET.map((c) => ({ ...c, re: new RegExp(`\\b${c.phrase.split(' ').join('\\s+')}\\b`, 'gi') }));

/** Every claim in a text that waits for its slice: the phrase as written, the slice, and up to 40 characters on each side. */
export function findNotYet(text) {
  const out = [];
  for (const c of NOT_YET_RE) {
    for (const m of text.matchAll(c.re)) {
      const around = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ');
      out.push({ phrase: m[0], until: c.until, around });
    }
  }
  return out;
}

/** The visible text kept outside the bundle: the page's words contract and the README a judge reads first. */
export const SOURCE_FILES = [
  join(ROOT, 'contracts', 'ui_text.json'), join(ROOT, 'README.md'),
  join(ROOT, 'src', 'ubograph', 'data', 'countries.json'), join(ROOT, 'src', 'ubograph', 'countries.py'),
  join(ROOT, 'contracts', 'snapshot.schema.json'), join(ROOT, 'pyproject.toml'), join(ROOT, 'Makefile'), join(ROOT, '.env.example'),
  join(ROOT, 'tools', 'check_secrets.py'),
  ...walk(join(ROOT, 'web', 'public')).filter((f) => new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.txt', '.md', '.xml', '.webmanifest', '.map']).has(extname(f).toLowerCase())),
];

/**
 * The model's prompt, never shown, so not visible text (WOA-WORDING review, 3b). make web-hosted scans the hosted build (review SHOULD-1),
 * which bundles it only to hash it: the browser sends prompt_version, and the door Worker sends its own copy to the model. Only the WHOLE
 * prompt is skipped, as one unit, written with real newlines or JSON-escaped ones (WOA-WORDING fix2, re-check RC-SHOULD-1). One of its lines
 * on its own (with other words, alone, in index.html, or a part of it) is visible text and fails like any other. A dist may hold it once.
 * Read at run time, so a prompt edit needs no change here. A banned line under 40 characters is refused: the gate then fails with a FAIL
 * line and skips nothing. `lines` are the prompt's lines that hold a banned phrase (what the skip lets through).
 */
export const PROMPT_FILE = join(ROOT, 'contracts', 'agent', 'chat.json');
export function loadPrompt(file = PROMPT_FILE) {
  let prompt;
  try {
    prompt = JSON.parse(readFileSync(file, 'utf8')).prompt;
  } catch (e) {
    return { prompt: null, lines: [], errors: [`${file}: cannot read the model's prompt (${e.message})`] };
  }
  if (typeof prompt !== 'string' || prompt === '') return { prompt: null, lines: [], errors: [`${file}: no prompt`] };
  const lines = prompt.split('\n').filter((l) => findBanned(l).length > 0);
  const errors = lines.filter((l) => l.length < 40).map((l) => `${file}: the prompt line "${l}" is too short to skip as the prompt's own`);
  return errors.length ? { prompt: null, lines, errors } : { prompt, lines, errors };
}

/** The text files of a build (images and the wasm are not text a visitor reads as words). */
const TEXT_EXT = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.txt', '.md', '.xml', '.webmanifest', '.map']);

/** Every hit in a text: the phrase as written and up to 40 characters on each side, one line. */
export function findBanned(text) {
  const out = [];
  for (const m of text.matchAll(BANNED_RE)) {
    const around = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ');
    out.push({ phrase: m[0], around });
  }
  for (const m of text.matchAll(BANNED_REAL_DATA_RE)) {
    const around = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ');
    out.push({ phrase: m[0], around });
  }
  return out;
}

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const rel = (base, f) => relative(base, f).split(sep).join('/');

/** The whole check. `dists`: built folders (each must exist); `files`: single text files; `promptFile`: the model's prompt (tests only). */
export function scanWording({ dists, files, promptFile = PROMPT_FILE }) {
  const errors = [];
  let scanned = 0;
  let promptSkipped = 0;
  const P = loadPrompt(promptFile);
  errors.push(...P.errors);
  const forms = P.prompt === null ? [] : [...new Set([P.prompt, JSON.stringify(P.prompt).slice(1, -1)])];
  const read = (f, label, built) => {
    scanned += 1;
    let text = readFileSync(f, 'utf8');
    const allowed = REAL_DATA_ALLOWLIST.get(rel(ROOT, f)) ?? [];
    for (const phrase of allowed) text = text.replace(phrase, '');
    let skipped = 0;
    if (built) for (const w of forms) { const n = text.split(w).length - 1; if (n > 0) { skipped += n; text = text.split(w).join(' '); } }
    for (const h of findBanned(text)) errors.push(`${label}: "${h.phrase}" in ...${h.around}...`);
    for (const h of findNotYet(text)) errors.push(`${label}: "${h.phrase}" is not true until ${h.until}, in ...${h.around}...`);
    return skipped;
  };
  for (const d of dists) {
    if (!existsSync(d) || !statSync(d).isDirectory()) {
      errors.push(`${d} is not built; build it first`);
      continue;
    }
    let inDist = 0;
    for (const f of walk(d)) if (TEXT_EXT.has(extname(f).toLowerCase())) inDist += read(f, `${rel(ROOT, d)}/${rel(d, f)}`, true);
    promptSkipped += inDist;
    if (inDist > 1) errors.push(`${rel(ROOT, d)} holds the model's prompt ${inDist} times; one copy (the hosted chunk) is the most expected`);
  }
  for (const f of files) {
    if (!existsSync(f)) {
      errors.push(`${f} is missing`);
      continue;
    }
    read(f, rel(ROOT, f), false);
  }
  return { ok: errors.length === 0, errors, scanned, promptSkipped };
}

export function main(argv) {
  const dists = [];
  let promptFile = PROMPT_FILE;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dist') dists.push(resolve(argv[(i += 1)]));
    else if (argv[i] === '--prompt') promptFile = resolve(argv[(i += 1)]);
  }
  const r = scanWording({ dists: dists.length ? dists : [join(WEB, 'dist-site'), join(WEB, 'dist-public')], files: SOURCE_FILES, promptFile });
  for (const e of r.errors) console.error(`FAIL ${e}`);
  console.log(`check-wording: ${r.scanned} files read for ${BANNED_PHRASES.map((p) => `"${p}"`).join(', ')}; not yet: ${NOT_YET.map((c) => `"${c.phrase}" (${c.until})`).join(', ')}`);
  if (r.promptSkipped > 0) console.log(`check-wording: ${r.promptSkipped} ${r.promptSkipped === 1 ? 'copy' : 'copies'} of the model's prompt skipped in built files (contracts/agent/chat.json, whole, never shown)`);
  console.log(r.ok ? 'check-wording: PASS' : `check-wording: FAIL (${r.errors.length})`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
