// Publish gate (STEP4-BRAND fix2, D-28, changed by D-59 and its follow-up): the public repo holds exactly five files of web/brand-neo4j/ (the Relate
// lockup and two poses of Archie, unmodified, by name and bytes, and beside them the Apache-2.0 text and NOTICE.md, byte for byte as the private repo holds
// them: Apache-2.0 asks redistributors to pass both on) and no other brand mark. The list is DIST_BRAND_NAMES of check-bundle.mjs, the one the
// bundle gate reads. SOURCES.json and the Neo4j logo stay in the private repo.
//   node web/scripts/publish-check.mjs <dir>            check a public tree (make publish-check DIR=<dir>)
//   node web/scripts/publish-check.mjs --build <out>    build the public tree: `git archive HEAD` into <out> (new or empty, outside the repo),
//                                                       strip it (stripTree), then check it (make public-tree OUT=<out>)
// Exit 0 PASS, 1 FAIL, 2 nothing checked (usage, a missing folder, a refused --build folder). Last line: publish-check: PASS|FAIL (n).
// Run it from the private repo: the marks it compares against are the files of this tree's web/brand-neo4j/ and the Neo4j logo of the
// Landing credits (check-bundle.mjs loadMarks). With no marks loaded it fails, because it could not see a renamed mark.
// What fails, per file of the tree (the root .git and the three gitignored installs, web/node_modules, tools/wasm-smoke/node_modules and tools/deploy/node_modules, are skipped; any other node_modules is read):
//   - any symlink; any file in a brand-neo4j folder that is not web/brand-neo4j/<one of the five files> with its recorded bytes (SOURCES.json,
//     another image, a nested copy, a changed byte); a tree that holds one official file without the other two, the Apache text or NOTICE.md;
//   - the bytes of a mark (sha256), a 64-byte run of its raw bytes (padded, cut or inside a tar), its base64 window (a data URI, also broken
//     into lines), the path data of a mark svg (raw or percent-encoded, in a file of any type that is not binary): the Neo4j logo, and a copy
//     of any file of the brand folder anywhere but its one place;
//   - an image file named like Neo4j or Relate (neo4j-icon.svg, relate-logo.png: no copy needed), and an SVG that says Neo4j or Relate in its text;
//   - a file named like a mark (its name stem) or like a brand signature of check-bundle.mjs;
//   - inside an image file (svg, webp, png, ...): every brand signature of check-bundle.mjs (the Neo4j logo name, the retired pixel logomark).
// Still not seen (see the PUB-T1 report): a re-encoded, resized or redrawn mark, a mark inside a compressed file (.zip, .gz of compressible
// data), a mark baked into a picture, base64 with a different alignment, and git history.
// The credit in words ("powered by Relate by Neo4j") is allowed in code, docs and data; only image files are read for the name.
// Code and docs may name the official files (the code that ships them is public), so their text is read for mark bytes, base64 and
// path data only.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ALLOWED_BRAND_FILES, BRAND_DIR, BRAND_SIGNATURES, DIST_BRAND_NAMES, DIST_NAMES, EXTRA_MARKS, NOTICE_FILES, OFFICIAL_NAMES, expectedSha, loadMarks, missingBeside } from './check-bundle.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '..', '..');

/**
 * What the strip step removes, repo-relative: what the brand folder holds beyond the five files that ship (SOURCES.json) and the Neo4j logo of
 * the Landing credits. The three official files and the two notices stay.
 */
export const STRIP = [
  ...(existsSync(BRAND_DIR) ? readdirSync(BRAND_DIR).filter((n) => !DIST_BRAND_NAMES.includes(n)).sort().map((n) => join(BRAND_DIR, n)) : []),
  ...EXTRA_MARKS,
].map((f) => relative(REPO, f).split(sep).join('/'));

/** The installs `.gitignore` holds out of the repo (/web/node_modules/, /tools/wasm-smoke/node_modules/, /tools/deploy/node_modules/); a test pins this list to it. */
export const IGNORED_DEP_DIRS = ['web/node_modules', 'tools/wasm-smoke/node_modules', 'tools/deploy/node_modules'];

const IMAGE_EXT = new Set(['.svg', '.webp', '.png', '.jpg', '.jpeg', '.gif', '.avif', '.ico', '.bmp', '.tif', '.tiff']);
/** Skipped, as paths of the tree: the root .git, and the two installs .gitignore keeps out of the repo. Every other .git or node_modules is read. */
const SKIP_PATHS = new Set(['.git', ...IGNORED_DEP_DIRS]);
/** A raster or vector mark is found by name: an image file whose name says Neo4j or Relate (relate-logo.png, neo4j-icon.svg; not correlate, not related). */
const MARK_NAME = /neo4j|(?<![a-z])relate(?![a-z])|(?<![a-z])relate(?=logo|mark|lockup|brand)/i;
const looksBinary = (buf) => buf.subarray(0, 8000).includes(0);
const pctDecode = (s) => s.replace(/%([0-9A-Fa-f]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16)));

/** Strip a fresh copy of the repo into the public tree. Returns what it removed. */
export function stripTree(dir) {
  const done = [];
  for (const p of STRIP) {
    const abs = join(dir, ...p.split('/'));
    if (existsSync(abs)) {
      rmSync(abs, { recursive: true, force: true });
      done.push(p);
    }
  }
  return done;
}

/** Three 64-byte runs from inside each mark's raw bytes (a quarter, half and three quarters in): the same in any copy that is padded, cut, or inside a container. */
const windows = new WeakMap();
function rawWindows(m) {
  if (!windows.has(m)) {
    const w = [];
    try {
      const b = readFileSync(m.file);
      if (b.length >= 256) for (const at of [Math.floor(b.length / 4), Math.floor(b.length / 2), Math.floor((b.length * 3) / 4)]) w.push(b.subarray(at - 32, at + 32));
    } catch { /* a mark with no file (a test double) has no windows */ }
    windows.set(m, w);
  }
  return windows.get(m);
}

/** One error line per finding, `publish: <path in the tree> <what>`. `marks` defaults to the private repo's marks. */
export function checkPublicTree(dir, marks = loadMarks()) {
  const errors = [];
  if (marks.length === 0) errors.push('publish: no reference marks loaded (run the gate from the private working repo, where web/brand-neo4j/ is)');
  const rel = (p) => relative(dir, p).split(sep).join('/');
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isSymbolicLink()) errors.push(`publish: ${rel(p)} is a symlink (a public tree holds plain files only)`);
      else if (e.isDirectory()) {
        if (SKIP_PATHS.has(rel(p))) continue;
        walk(p);
      } else if (e.isFile()) files.push(p);
    }
  };
  walk(dir);
  for (const f of files) {
    const r = rel(f);
    const ext = extname(f).toLowerCase();
    const image = IMAGE_EXT.has(ext);
    const buf = readFileSync(f);
    const sha = createHash('sha256').update(buf).digest('hex');
    // D-59: a file in a brand-neo4j folder is allowed only as web/brand-neo4j/<one of the allowed files> with its recorded bytes
    if (r.split('/').includes('brand-neo4j')) {
      const name = r.slice('web/brand-neo4j/'.length);
      if (!(r.startsWith('web/brand-neo4j/') && expectedSha(name, BRAND_DIR) === sha)) {
        errors.push(`publish: ${r} is not one of the files allowed in web/brand-neo4j/ (${DIST_NAMES}, unmodified)`);
      }
      continue;
    }
    const same = marks.filter((m) => m.sha256 === sha);
    if (same.length) {
      for (const m of same) errors.push(`publish: ${r} has the bytes of ${m.label}`);
      continue;
    }
    for (const m of marks) if (m.stem && basename(r).includes(m.stem)) errors.push(`publish: ${r} is named like ${m.label}`);
    if (image && MARK_NAME.test(basename(r))) errors.push(`publish: ${r} is an image named like a Neo4j or Relate mark`);
    for (const s of BRAND_SIGNATURES) if (s.path && s.re.test(r)) errors.push(`publish: ${r} is named like ${s.what}`);
    const raw = buf.toString('latin1');
    const text = raw.includes('%') && !looksBinary(buf) ? `${raw}\n${pctDecode(raw)}` : raw;
    if (image) for (const s of BRAND_SIGNATURES) if (s.path !== 'only' && s.re.test(text)) errors.push(`publish: ${r} holds ${s.what}`);
    if (ext === '.svg' && MARK_NAME.test(text)) errors.push(`publish: ${r} holds the name Neo4j or Relate (a logo drawn with its name)`);
    const squeezed = !looksBinary(buf) && /\s/.test(raw) ? raw.replace(/[\s\\]+/g, '') : raw; // base64 broken into lines (and CSS or JS line continuations)
    for (const m of marks) {
      if (rawWindows(m).some((w) => buf.includes(w))) errors.push(`publish: ${r} holds a run of the bytes of ${m.label}`);
      if (m.b64 && (raw.includes(m.b64) || squeezed.includes(m.b64))) errors.push(`publish: ${r} holds ${m.label} as base64`);
      if (m.paths.some((p) => text.includes(p))) errors.push(`publish: ${r} holds the path data of ${m.label}`);
    }
  }
  const present = new Set(files.map(rel));
  for (const n of missingBeside(present, 'web/brand-neo4j', NOTICE_FILES)) errors.push(`publish: web/brand-neo4j/${n} is missing: a public tree that holds the Relate lockup or Archie carries the Apache-2.0 text and the notice beside them (the copy in web/brand-neo4j/)`);
  for (const n of missingBeside(present, 'web/brand-neo4j', Object.keys(ALLOWED_BRAND_FILES))) errors.push(`publish: web/brand-neo4j/${n} is missing: the official brand files ship together (${OFFICIAL_NAMES}), so a tree that holds one holds all of them`);
  if (!existsSync(join(dir, 'README.md'))) errors.push('publish: README.md is missing');
  return [...new Set(errors)];
}

function report(dir, marks, extra = []) {
  const errors = checkPublicTree(dir, marks);
  const n = (d) => readdirSync(d, { withFileTypes: true }).reduce((k, e) => k + (e.isDirectory() && !SKIP_PATHS.has(relative(dir, join(d, e.name)).split(sep).join('/')) ? n(join(d, e.name)) : e.isFile() ? 1 : 0), 0);
  for (const l of extra) console.log(l);
  console.log(`publish-check: ${n(dir)} files, ${marks.length} reference marks, ${BRAND_SIGNATURES.length} signatures, tree ${dir}`);
  for (const e of errors) console.error(`FAIL ${e}`);
  console.log(errors.length ? `publish-check: FAIL (${errors.length})` : 'publish-check: PASS');
  return errors.length ? 1 : 0;
}

/** `git archive HEAD` of this repo into out (new or empty, outside the repo), strip it, check it. */
function build(outArg) {
  const out = resolve(outArg);
  const top = spawnSync('git', ['-C', REPO, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0 || resolve(top.stdout.trim()) !== REPO) {
    console.error(`publish-check: ${REPO} is not its own git checkout, so git archive would read another tree`);
    return 2;
  }
  if (out === REPO || out.startsWith(REPO + sep)) {
    console.error(`publish-check: the public tree must be outside the repo (got ${out})`);
    return 2;
  }
  if (existsSync(out) && (!lstatSync(out).isDirectory() || readdirSync(out).length > 0)) {
    console.error(`publish-check: ${out} exists and is not empty; give a new or empty folder`);
    return 2;
  }
  mkdirSync(out, { recursive: true });
  const sha = spawnSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const a = spawnSync('bash', ['-c', 'set -o pipefail; git -C "$1" archive --format=tar HEAD | tar -x -C "$2"', 'archive', REPO, out], { encoding: 'utf8' });
  if (a.status !== 0) {
    console.error(`publish-check: git archive failed: ${a.stderr}`);
    return 1;
  }
  const dirty = spawnSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.trim();
  const lines = [`publish-check: public tree of commit ${sha} in ${out}`];
  if (dirty) lines.push('publish-check: note: the work tree has uncommitted changes; they are not in the public tree (it is HEAD only)');
  try {
    lines.push(`publish-check: stripped ${stripTree(out).join(', ')}`);
  } catch (e) {
    console.error(`FAIL publish: ${e.message}`);
    console.log('publish-check: FAIL (1)');
    return 1;
  }
  return report(out, loadMarks(), lines);
}

function main(argv) {
  if (argv[0] === '--build') {
    if (!argv[1]) {
      console.error('usage: node web/scripts/publish-check.mjs --build <new or empty folder outside the repo>');
      return 2;
    }
    return build(argv[1]);
  }
  if (!argv[0]) {
    console.error('usage: node web/scripts/publish-check.mjs <public tree> | --build <out>');
    return 2;
  }
  const dir = resolve(argv[0]);
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) {
    console.error(`publish-check: ${dir} is not a folder`);
    return 2;
  }
  return report(dir, loadMarks());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
