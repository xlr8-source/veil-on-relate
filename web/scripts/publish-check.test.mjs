// Run with: node --test scripts/publish-check.test.mjs   (from web/; vitest only includes src/**, so this file uses node:test)
// The publish gate (STEP4-BRAND fix2, D-28, changed by D-59 and its follow-up): the public repo holds exactly four files of web/brand-neo4j/ (the
// Relate lockup and Archie, unmodified, and beside them the Apache-2.0 text and NOTICE.md, byte for byte) and no other brand mark. The marks come
// from the private repo (this tree); the trees checked here are planted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync, symlinkSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadMarks, EXTRA_MARKS } from './check-bundle.mjs';
import { checkPublicTree, stripTree, STRIP, IGNORED_DEP_DIRS } from './publish-check.mjs';
import { BRAND_PRESENCE, SKIP_NO_MARKS, presenceProblems } from './brand-presence.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const REPO = resolve(WEB, '..');
const BRAND = join(WEB, 'brand-neo4j');
const SCRIPT = join(here, 'publish-check.mjs');
/** --build archives this repo, so it needs its own git checkout; a fresh public tree folder (make public-tree) has no .git (fix3). */
const top = spawnSync('git', ['-C', REPO, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
const NOT_A_CHECKOUT = top.status === 0 && resolve(top.stdout.trim()) === REPO ? false : 'this tree is not its own git checkout (a fresh public tree folder has no .git), so --build cannot run here';
const brandFile = (name) => readFileSync(join(BRAND, name));
const firstPath = (svg) => /\sd="([^"]{20,})"/.exec(svg)[1];
const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

const README_OK = `# VEIL\n\nSome text.\n\n## Licence\n\nMIT. See \`LICENSE\`.\n`;
const OFFICIAL = ['archie-mascot.png', 'archie-relate-laptop.webp', 'relate-lockup-light.svg'];
const NOTICES = ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md'];
/** The five files the public tree holds in web/brand-neo4j/, in the order an error line lists them (sorted). */
const SHIPPED = [...NOTICES, ...OFFICIAL].sort();
/** The one error line for a file in a brand-neo4j folder that is not one of the allowed files, unmodified, at web/brand-neo4j/. */
const NOT_ALLOWED = (r) => `publish: ${r} is not one of the files allowed in web/brand-neo4j/ (${SHIPPED.join(', ')}, unmodified)`;
/** The error line for an official file missing from a tree that holds another one: the official files ship together. */
const MISSING_OFFICIAL = (n) => `publish: web/brand-neo4j/${n} is missing: the official brand files ship together (${OFFICIAL.join(', ')}), so a tree that holds one holds all of them`;
/** The error line for a notice file missing from a tree that holds the Relate lockup or Archie. */
const MISSING = (n) => `publish: web/brand-neo4j/${n} is missing: a public tree that holds the Relate lockup or Archie carries the Apache-2.0 text and the notice beside them (the copy in web/brand-neo4j/)`;
const flip = (buf) => {
  const b = Buffer.from(buf);
  b[Math.floor(b.length / 2)] ^= 1;
  return b;
};

/**
 * A small public tree in the shape of the repo: the five brand files at web/brand-neo4j/ (D-59 and its follow-up), code that names them,
 * the VEIL lockup, a tool logo, register data with a person called Archie, a test file named after Archie. It must pass.
 */
function makeTree(over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pub-tree-'));
  const files = {
    'README.md': README_OK,
    'LICENSE': 'MIT License\n',
    'web/src/brandAssets.ts': "export const LOGO_LIGHT_FILE = 'relate-lockup-light.svg';\nconst rel = '../brand-neo4j/' + name;\n",
    'web/src/brand.ts': "export const TRADEMARK_LINE = BRAND_ON ? 'Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by Neo4j.' : null;\n",
    'web/src/mascot/registry.ts': "{ id: 'archie', alt: 'Archie, the Relate mascot' }\n",
    'web/brand-neo4j/relate-lockup-light.svg': brandFile('relate-lockup-light.svg'),
    'web/brand-neo4j/archie-relate-laptop.webp': brandFile('archie-relate-laptop.webp'),
    'web/brand-neo4j/archie-mascot.png': brandFile('archie-mascot.png'),
    'web/brand-neo4j/LICENSE-relate-web-Apache-2.0.txt': brandFile('LICENSE-relate-web-Apache-2.0.txt'),
    'web/brand-neo4j/NOTICE.md': brandFile('NOTICE.md'),
    'web/src/chat/archieStill.test.ts': 'it("Archie is still", () => {});\n',
    'web/scripts/check-bundle.mjs': 'const re = /logomark|M3 0h6v1h-6zM2 1h8v1h-8z/i;\n',
    'web/public/brand/lockup-light.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>',
    'web/src/pages/landing/logos/vite-logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1h8v8z"/></svg>',
    'web/public/data/uk/people.json': '[{"n":"Archie Q."},{"c":"ARCHIE\'S TEST BAKERY LTD"}]',
    'docs/VOICE.md': '- Archie is the chat face while the brand switch is on.\n',
    ...over,
  };
  for (const [name, body] of Object.entries(files)) {
    if (body === null) continue;
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

/** Every publish error for one planted tree; the tree is removed after. */
function plant(over) {
  const dir = makeTree(over);
  try {
    return checkPublicTree(dir, loadMarks());
  } finally {
    cleanup(dir);
  }
}

// fix3: the tests below that need the private marks skip in the public tree, with the reason. This guard fails in a private tree that
// lost any of them, so a skip there can never hide a deleted folder (the same guard runs in vitest, brandSwitch.test.ts).
test('GUARD: the private repo keeps SOURCES.json of the brand folder and the Neo4j logo; only the public tree (both missing, git tracks neither: a clone of it too) may lack them', () => {
  assert.deepEqual(presenceProblems(BRAND_PRESENCE), []);
});

const has = (errors, line) => assert.ok(errors.includes(line), `missing ${JSON.stringify(line)} in ${JSON.stringify(errors)}`);

test('publish: a clean public tree passes (code that names the switch, the VEIL lockup, tool logos, a register person called Archie)', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual(plant({}), []);
});

test('publish: the gate reads its marks from the private brand folder: every file there, and the Neo4j logo of the Landing credits', { skip: SKIP_NO_MARKS }, () => {
  const marks = loadMarks();
  assert.ok(marks.length >= readdirSync(BRAND).length, `${marks.length} marks`);
  assert.deepEqual(STRIP, ['web/brand-neo4j/SOURCES.json', 'web/src/pages/landing/logos/neo4j-logo.svg']);
  assert.equal(EXTRA_MARKS.length, 1);
});

test('publish: the five files at web/brand-neo4j/ pass; FAILS (red plant 1) on another file there (SOURCES.json, the Neo4j logo, the kit\'s flair or faceless arch), a changed byte in any of the five, or a brand-neo4j folder anywhere else', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual(plant({}), []);
  has(plant({ 'web/brand-neo4j/SOURCES.json': brandFile('SOURCES.json') }), NOT_ALLOWED('web/brand-neo4j/SOURCES.json'));
  has(plant({ 'web/brand-neo4j/extra.png': 'x' }), NOT_ALLOWED('web/brand-neo4j/extra.png'));
  has(plant({ 'web/brand-neo4j/archie-mascot-flair.png': 'x' }), NOT_ALLOWED('web/brand-neo4j/archie-mascot-flair.png'));
  has(plant({ 'web/brand-neo4j/archie-arch.png': 'x' }), NOT_ALLOWED('web/brand-neo4j/archie-arch.png'));
  has(plant({ 'web/brand-neo4j/neo4j-logo.svg': readFileSync(EXTRA_MARKS[0]) }), NOT_ALLOWED('web/brand-neo4j/neo4j-logo.svg'));
  for (const n of SHIPPED) {
    has(plant({ [`web/brand-neo4j/${n}`]: flip(brandFile(n)) }), NOT_ALLOWED(`web/brand-neo4j/${n}`));
    has(plant({ [`web/brand-neo4j/${n}`]: Buffer.concat([brandFile(n), Buffer.from(' ')]) }), NOT_ALLOWED(`web/brand-neo4j/${n}`));
    has(plant({ [`web/public/brand-neo4j/${n}`]: brandFile(n) }), NOT_ALLOWED(`web/public/brand-neo4j/${n}`));
  }
  has(plant({ 'web/public/brand-neo4j/x.txt': 'x' }), NOT_ALLOWED('web/public/brand-neo4j/x.txt'));
});

test('publish: FAILS (red plant 4) on a tree that holds the Relate lockup or Archie without the Apache-2.0 text or without NOTICE.md, each named', { skip: SKIP_NO_MARKS }, () => {
  for (const n of NOTICES) assert.deepEqual(plant({ [`web/brand-neo4j/${n}`]: null }), [MISSING(n)], `${n} deleted`);
  assert.deepEqual(plant({ 'web/brand-neo4j/LICENSE-relate-web-Apache-2.0.txt': null, 'web/brand-neo4j/NOTICE.md': null }).sort(), NOTICES.map(MISSING).sort());
  // any official file alone is enough to need both notices, and the other official files, which ship with it
  for (const keep of OFFICIAL) {
    const only = Object.fromEntries(SHIPPED.filter((n) => n !== keep).map((n) => [`web/brand-neo4j/${n}`, null]));
    const want = [...NOTICES.map(MISSING), ...OFFICIAL.filter((n) => n !== keep).map(MISSING_OFFICIAL)].sort();
    assert.deepEqual(plant(only).sort(), want, `${keep} alone`);
  }
  // a tree with no Relate file needs no notice
  assert.deepEqual(plant(Object.fromEntries(SHIPPED.map((n) => [`web/brand-neo4j/${n}`, null]))), []);
});

test('publish: FAILS (red plant) on a tree that holds one official file without another, each named (a pose deleted from the tree is a broken image)', { skip: SKIP_NO_MARKS }, () => {
  for (const n of OFFICIAL) assert.deepEqual(plant({ [`web/brand-neo4j/${n}`]: null }), [MISSING_OFFICIAL(n)], `${n} deleted`);
});

test('publish: the notices are compared with the copies in web/brand-neo4j/ of the private repo, not a pinned hash (a changed copy fails, an equal copy passes)', { skip: SKIP_NO_MARKS }, () => {
  for (const n of NOTICES) {
    assert.deepEqual(plant({ [`web/brand-neo4j/${n}`]: brandFile(n) }), [], `${n} byte for byte`);
    has(plant({ [`web/brand-neo4j/${n}`]: Buffer.from(`${brandFile(n)}\n`) }), NOT_ALLOWED(`web/brand-neo4j/${n}`));
  }
});

test('publish: FAILS (red plant 2) on a mark file renamed and moved elsewhere (its bytes), each file of the brand folder', { skip: SKIP_NO_MARKS }, () => {
  const over = {};
  for (const name of readdirSync(BRAND)) over[`web/public/img/renamed-${name.length}-${name.replace(/[^a-z]/gi, '').slice(0, 3)}.bin`] = brandFile(name);
  const errors = plant(over);
  for (const name of readdirSync(BRAND)) {
    has(errors, `publish: web/public/img/renamed-${name.length}-${name.replace(/[^a-z]/gi, '').slice(0, 3)}.bin has the bytes of web/brand-neo4j/${name}`);
  }
  has(plant({ 'web/src/pages/landing/credits/n.svg': readFileSync(EXTRA_MARKS[0]) }), 'publish: web/src/pages/landing/credits/n.svg has the bytes of web/src/pages/landing/logos/neo4j-logo.svg');
});

test('publish: FAILS (red plant 3) on logo path data in an SVG: the Relate by Neo4j lockup and the Neo4j logo, raw and percent-encoded', { skip: SKIP_NO_MARKS }, () => {
  const lockup = firstPath(brandFile('relate-lockup-light.svg').toString('utf8'));
  has(plant({ 'web/public/brand/partner.svg': `<svg xmlns="http://www.w3.org/2000/svg"><path d="${lockup}"/></svg>` }),
    'publish: web/public/brand/partner.svg holds the path data of web/brand-neo4j/relate-lockup-light.svg');
  const neo = firstPath(readFileSync(EXTRA_MARKS[0], 'utf8'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${neo}"/></svg>`;
  has(plant({ 'web/src/pages/landing/n.ts': `export const s = "data:image/svg+xml,${encodeURIComponent(svg)}";` }),
    'publish: web/src/pages/landing/n.ts holds the path data of web/src/pages/landing/logos/neo4j-logo.svg');
});

test('publish: FAILS on a file named like a mark, base64 of a mark, and the retired logomark inside an image', { skip: SKIP_NO_MARKS }, () => {
  has(plant({ 'web/public/relate-lockup-light.svg': '<svg/>' }), 'publish: web/public/relate-lockup-light.svg is named like web/brand-neo4j/relate-lockup-light.svg');
  has(plant({ 'web/src/pages/landing/logos/neo4j-logo.svg': '<svg/>' }), 'publish: web/src/pages/landing/logos/neo4j-logo.svg is named like web/src/pages/landing/logos/neo4j-logo.svg');
  const b64 = brandFile('archie-relate-laptop.webp').toString('base64');
  has(plant({ 'web/src/chat/face.css': `.a{background:url(data:image/webp;base64,${b64})}` }), 'publish: web/src/chat/face.css holds web/brand-neo4j/archie-relate-laptop.webp as base64');
  has(plant({ 'web/public/img/mark.svg': '<svg><path d="M3 0h6v1h-6zM2 1h8v1h-8z"/></svg>' }), 'publish: web/public/img/mark.svg holds the retired Relate pixel logomark');
});

test('publish: the Archie word is never looked for in the register data (a person may be called Archie), nor in code or docs', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual(plant({ 'web/public/data/uk/x.json': '{"n":"Archie Q."}', 'web/src/chat/ChatPanel.tsx': 'persona === "archie"' }), []);
});

// PUB-T1: the blind spots of the STEP4-BRAND re-check (C01 to C08), closed where it is cheap and costs no false positive.
const NEO_SVG = () => readFileSync(EXTRA_MARKS[0], 'utf8');
const ARCHIE = () => brandFile('archie-relate-laptop.webp');

test('PUB-T1 C07: FAILS on an image named like Neo4j or Relate that the gate holds no copy of (neo4j-icon.svg, relate-logo.png, anywhere)', { skip: SKIP_NO_MARKS }, () => {
  const names = ['web/public/img/neo4j-icon.svg', 'web/public/img/relate-logo.png', 'docs/img/Relate_Logo.webp', 'docs/x/relatelogo.jpg', 'web/src/n/Neo4j.ico', 'a/b/c/neo4j.png'];
  const errors = plant(Object.fromEntries(names.map((n) => [n, 'x'])));
  for (const n of names) has(errors, `publish: ${n} is an image named like a Neo4j or Relate mark`);
});

test('publish: FAILS on an Archie image that is not one of the two poses (the kit\'s arch or flair), anywhere but web/brand-neo4j/; a file that only holds the words is clean', { skip: SKIP_NO_MARKS }, () => {
  const names = ['web/public/img/archie-arch.png', 'web/public/img/archie-mascot-flair-Ab12Cd34.png', 'docs/img/Archie-Flair.svg'];
  const errors = plant(Object.fromEntries(names.map((n) => [n, 'x'])));
  for (const n of names) has(errors, `publish: ${n} is named like an Archie image that is not one of the two poses`);
  assert.deepEqual(plant({ 'web/src/x.ts': 'const a = "archie-arch.png"', 'web/public/data/uk/archie-arch.json': '{}', 'web/public/img/ownership-hierarchies.png': 'x' }), []);
});

test('PUB-T1 C07: FAILS on an SVG that says Neo4j or Relate in its text, under any name', { skip: SKIP_NO_MARKS }, () => {
  has(plant({ 'web/public/img/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><title>Neo4j</title><path d="M0 0h1z"/></svg>' }), 'publish: web/public/img/icon.svg holds the name Neo4j or Relate (a logo drawn with its name)');
  has(plant({ 'web/public/img/badge.svg': '<svg><text>Relate by x</text></svg>' }), 'publish: web/public/img/badge.svg holds the name Neo4j or Relate (a logo drawn with its name)');
  has(plant({ 'web/public/img/relate.svg': '<svg/>' }), 'publish: web/public/img/relate.svg is an image named like a Neo4j or Relate mark');
});

test('PUB-T1 C07: no false positive: other words and other file types that hold the name stay clean', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual(plant({
    'web/public/img/correlate.png': 'x', 'web/public/img/related-companies.svg': '<svg><text>related companies, correlated, relationships</text></svg>',
    'web/public/img/calendar.svg': '<svg><desc>Correlate</desc></svg>',
    'web/src/core/relate/index.ts': 'export {};\n', 'tests/test_relate_features.py': 'pass\n', 'contracts/relate_features.json': '{}', 'docs/relate-notes.md': 'notes\n',
    'web/src/pages/landing/logos/SOURCES.json': '[{"file":"neo4j-logo.svg","name":"Neo4j"}]',
  }), []);
});

test('PUB-T1 C05: node_modules is skipped only where .gitignore ignores it; a folder of that name anywhere else is read', { skip: SKIP_NO_MARKS }, () => {
  has(plant({ 'docs/node_modules/x.webp': ARCHIE() }), 'publish: docs/node_modules/x.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp');
  has(plant({ 'web/src/node_modules/x.webp': ARCHIE() }), 'publish: web/src/node_modules/x.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp');
  has(plant({ 'node_modules/x.webp': ARCHIE() }), 'publish: node_modules/x.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp');
  has(plant({ 'docs/.git/x.webp': ARCHIE() }), 'publish: docs/.git/x.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp');
  // the three installs .gitignore holds out stay out (an `npm ci` in a checked tree must not make the gate read the packages)
  assert.deepEqual(plant({ 'web/node_modules/p/x.webp': ARCHIE(), 'tools/wasm-smoke/node_modules/p/x.webp': ARCHIE(), 'tools/deploy/node_modules/p/x.webp': ARCHIE(), '.git/objects/x.webp': ARCHIE() }), []);
});

test('PUB-T1 C05: the skipped install folders are exactly the node_modules lines of .gitignore', () => {
  const ign = readFileSync(join(REPO, '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
  const lines = ign.filter((l) => /^\/.*node_modules\/$/.test(l)).map((l) => l.slice(1, -1));
  assert.deepEqual([...IGNORED_DEP_DIRS].sort(), lines.sort());
});

test('PUB-T1 C01/C04: FAILS on a raster mark that is not byte-identical: one byte more, cut, padded, inside a tar or any other container', { skip: SKIP_NO_MARKS }, () => {
  const a = ARCHIE();
  const run = (n) => `publish: ${n} holds a run of the bytes of web/brand-neo4j/archie-relate-laptop.webp`;
  has(plant({ 'web/public/img/photo-3.webp': Buffer.concat([a, Buffer.from([0])]) }), run('web/public/img/photo-3.webp'));
  has(plant({ 'web/public/img/photo-4.bin': a.subarray(0, a.length - 40) }), run('web/public/img/photo-4.bin'));
  has(plant({ 'web/public/img/photo-5.bin': a.subarray(a.length >> 1) }), run('web/public/img/photo-5.bin'));
  has(plant({ 'docs/assets.tar': Buffer.concat([Buffer.alloc(512, 1), a, Buffer.alloc(300)]) }), run('docs/assets.tar'));
  const lockup = brandFile('relate-lockup-light.svg');
  has(plant({ 'docs/p.bin': Buffer.concat([Buffer.from('xx'), lockup, Buffer.from('yy')]) }), 'publish: docs/p.bin holds a run of the bytes of web/brand-neo4j/relate-lockup-light.svg');
});

test('PUB-T1 C08: FAILS on a mark in base64 broken into lines (a wrapped data URI, a PEM-style block)', { skip: SKIP_NO_MARKS }, () => {
  const b64 = ARCHIE().toString('base64');
  has(plant({ 'docs/wrapped.txt': `-----BEGIN-----\n${b64.replace(/(.{64})/g, '$1\n')}\n-----END-----\n` }), 'publish: docs/wrapped.txt holds web/brand-neo4j/archie-relate-laptop.webp as base64');
  has(plant({ 'web/src/x.css': `.a{background:url("data:image/webp;base64,${b64.replace(/(.{76})/g, '$1 \\\n')}")}` }), 'publish: web/src/x.css holds web/brand-neo4j/archie-relate-laptop.webp as base64');
});

test('PUB-T1 C06: FAILS on mark path data percent-encoded in a file of any type: .jsonl, .cypher, .csv, .mts, no extension', { skip: SKIP_NO_MARKS }, () => {
  const enc = encodeURIComponent(NEO_SVG());
  const over = {};
  for (const n of ['a.jsonl', 'b.cypher', 'c.csv', 'd.mts', 'LICENSEX', 'e.f.data']) over[`web/public/data/${n}`] = `x ${enc} y`;
  const errors = plant(over);
  for (const n of Object.keys(over)) has(errors, `publish: ${n} holds the path data of web/src/pages/landing/logos/neo4j-logo.svg`);
});

test('PUB-T1: the credit in words stays allowed: "powered by Relate by Neo4j", "Relate by Neo4j" in code, docs, data and the README', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual(plant({
    'README.md': `${README_OK}\nPowered by Relate by Neo4j.\n`,
    'docs/CREDITS.md': 'This site is powered by Relate by Neo4j. Relate is a trademark of Neo4j, Inc. See https://neo4j.com/ and https://relate.neo4j.io.\n',
    'web/src/pages/landing/Credit.tsx': 'export const Credit = () => <p>Built with Relate by Neo4j</p>;\nconst alt = "powered by Relate by Neo4j";\n',
    'web/src/copy.json': '{"credit":"powered by Relate by Neo4j","neo4j":"Neo4j Aura","relate":"Relate"}',
    'web/public/data/uk/note.jsonl': '{"t":"Relate by Neo4j, powered by Relate by Neo4j"}\n',
    'web/index.html': '<footer>powered by Relate by Neo4j</footer>',
    'web/src/pages/credits.css': '.credit::after{content:"Relate by Neo4j"}',
  }), []);
});

test('PUB-T1 SHOULD-1: every notice that cites the Neo4j Trademark Policy for a file under web/ names a file the strip step removes', { skip: SKIP_NO_MARKS }, () => {
  const cited = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('dist')) walk(p); }
      else if (e.name === 'SOURCES.json') {
        const each = (v) => {
          if (Array.isArray(v)) v.forEach(each);
          else if (v && typeof v === 'object') {
            if (typeof v.file === 'string' && /Neo4j Trademark Policy/i.test(JSON.stringify(v))) cited.push(join(dirname(p), v.file).slice(REPO.length + 1).split(/[\\/]/).join('/'));
            Object.values(v).forEach(each);
          }
        };
        each(JSON.parse(readFileSync(p, 'utf8')));
      }
    }
  };
  walk(WEB);
  assert.ok(cited.length >= 1, 'the Neo4j logo entry is expected');
  const inStrip = (f) => STRIP.some((s) => f === s || f.startsWith(`${s}/`));
  // D-59: the official files stay in the public tree, so they are the only cited files the strip step leaves
  assert.deepEqual(cited.filter((f) => !inStrip(f)).sort(), OFFICIAL.map((n) => `web/brand-neo4j/${n}`).sort().filter((f) => cited.includes(f)));
});

test('publish: FAILS on a symlink and on a missing README.md', () => {
  const dir = makeTree();
  try {
    symlinkSync(BRAND, join(dir, 'web', 'marks'));
    has(checkPublicTree(dir, loadMarks()), 'publish: web/marks is a symlink (a public tree holds plain files only)');
  } finally {
    cleanup(dir);
  }
  has(plant({ 'README.md': null }), 'publish: README.md is missing');
});

test('publish: FAILS with no reference marks: a gate run where there is no brand folder cannot see renamed marks', () => {
  const dir = makeTree();
  try {
    has(checkPublicTree(dir, []), 'publish: no reference marks loaded (run the gate from the private working repo, where web/brand-neo4j/ is)');
  } finally {
    cleanup(dir);
  }
});

test('stripTree: removes SOURCES.json of web/brand-neo4j/ and the Neo4j logo, keeps the five files; the stripped copy of this tree passes the gate and reads as a public tree', { skip: SKIP_NO_MARKS || NOT_A_CHECKOUT }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pub-strip-'));
  try {
    const ls = spawnSync('git', ['-C', REPO, 'ls-files', '-z'], { encoding: 'utf8' });
    assert.equal(ls.status, 0, ls.stderr);
    for (const f of ls.stdout.split('\0').filter(Boolean)) {
      if (!existsSync(join(REPO, f))) continue; // deleted in the work tree, not yet committed
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      copyFileSync(join(REPO, f), join(dir, f));
    }
    const before = checkPublicTree(dir, loadMarks());
    has(before, NOT_ALLOWED('web/brand-neo4j/SOURCES.json'));
    const removed = stripTree(dir);
    assert.deepEqual(removed, ['web/brand-neo4j/SOURCES.json', 'web/src/pages/landing/logos/neo4j-logo.svg']);
    assert.deepEqual(readdirSync(join(dir, 'web', 'brand-neo4j')).sort(), SHIPPED);
    for (const n of NOTICES) assert.ok(readFileSync(join(dir, 'web', 'brand-neo4j', n)).equals(brandFile(n)), `${n} byte for byte`);
    assert.ok(!existsSync(join(dir, 'web/src/pages/landing/logos/neo4j-logo.svg')));
    assert.deepEqual(checkPublicTree(dir, loadMarks()), []);
    // the tests that read SOURCES.json or the Neo4j logo skip in this tree: the notices that now ship must not make it look like the private repo
    const presence = await import(pathToFileURL(join(dir, 'web', 'scripts', 'brand-presence.mjs')).href);
    assert.deepEqual({ ...presence.BRAND_PRESENCE }, { folder: false, logo: false, tracked: false });
    assert.ok(presence.SKIP_NO_FOLDER && presence.SKIP_NO_LOGO && presence.SKIP_NO_MARKS);
    // F1: a clone of the public repo has a .git folder and is still the public tree: no guard line, and the GUARD test passes there
    for (const args of [['init', '-q'], ['add', '-A']]) {
      const g = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
      assert.equal(g.status, 0, g.stderr);
    }
    assert.deepEqual(presence.readPresence(), { folder: false, logo: false, tracked: false });
    assert.deepEqual(presence.presenceProblems(presence.readPresence()), []);
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const guard = spawnSync(process.execPath, ['--test', '--test-name-pattern=GUARD', 'web/scripts/publish-check.test.mjs'], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(guard.status, 0, guard.stdout + guard.stderr);
    assert.match(guard.stdout, /# pass [1-9]/);
    assert.match(guard.stdout, /# fail 0/);
  } finally {
    cleanup(dir);
  }
});

test('F1: presence is read per tree: a git checkout that tracks both private files fails when one or both are deleted (restored: passes); a tree that never had them passes, with or without .git', async () => {
  const { readPresence } = await import('./brand-presence.mjs');
  const FILES = ['web/brand-neo4j/SOURCES.json', 'web/src/pages/landing/logos/neo4j-logo.svg'];
  const git = (dir, ...args) => assert.equal(spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).status, 0, args.join(' '));
  const put = (dir, f) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), `private ${f}\n`);
  };
  const pub = mkdtempSync(join(tmpdir(), 'pub-presence-pub-'));
  const priv = mkdtempSync(join(tmpdir(), 'pub-presence-priv-'));
  try {
    // the public tree: neither file, a notice beside the brand files; no .git, then a fresh clone's .git
    put(pub, 'web/brand-neo4j/NOTICE.md');
    assert.deepEqual(presenceProblems(readPresence(pub)), [], 'public tree, no .git');
    git(pub, 'init', '-q');
    git(pub, 'add', '-A');
    assert.deepEqual(presenceProblems(readPresence(pub)), [], 'public tree, cloned');
    // the private repo: both tracked
    for (const f of FILES) put(priv, f);
    git(priv, 'init', '-q');
    git(priv, 'add', '-A');
    assert.deepEqual(readPresence(priv), { folder: true, logo: true, tracked: true });
    assert.deepEqual(presenceProblems(readPresence(priv)), [], 'private repo, both here');
    for (const f of FILES) {
      rmSync(join(priv, f));
      const one = presenceProblems(readPresence(priv));
      assert.equal(one.length, 1, `${f} deleted: ${JSON.stringify(one)}`);
      assert.ok(one[0].startsWith(`${f} is missing`), one[0]);
      put(priv, f);
      assert.deepEqual(presenceProblems(readPresence(priv)), [], `${f} restored`);
    }
    for (const f of FILES) rmSync(join(priv, f));
    assert.equal(presenceProblems(readPresence(priv)).length, 2, 'both deleted, git still tracks them');
  } finally {
    cleanup(pub);
    cleanup(priv);
  }
});

test('CLI: <dir> exits 1 with FAIL lines on a planted tree and 0 with PASS on a clean one; no dir is a usage error (2)', { skip: SKIP_NO_MARKS }, () => {
  const bad = makeTree({ 'web/brand-neo4j/SOURCES.json': brandFile('SOURCES.json') });
  const good = makeTree();
  try {
    const no = spawnSync(process.execPath, [SCRIPT, bad], { encoding: 'utf8' });
    assert.equal(no.status, 1, no.stdout + no.stderr);
    assert.match(no.stderr, /^FAIL publish: web\/brand-neo4j\/SOURCES\.json is not one of the files/m);
    assert.match(no.stdout, /publish-check: FAIL \(\d+\)$/m);
    const ok = spawnSync(process.execPath, [SCRIPT, good], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /publish-check: \d+ files, \d+ reference marks/);
    assert.match(ok.stdout, /publish-check: PASS$/m);
    const usage = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(usage.status, 2);
    const missing = spawnSync(process.execPath, [SCRIPT, join(good, 'nope')], { encoding: 'utf8' });
    assert.equal(missing.status, 2);
  } finally {
    cleanup(bad);
    cleanup(good);
  }
});

test('CLI --build: refuses a folder inside the repo or one that is not empty (nothing is written)', { skip: NOT_A_CHECKOUT }, () => {
  const inside = spawnSync(process.execPath, [SCRIPT, '--build', join(WEB, 'public-tree-test')], { encoding: 'utf8' });
  assert.equal(inside.status, 2);
  assert.match(inside.stderr, /outside the repo/);
  assert.ok(!existsSync(join(WEB, 'public-tree-test')));
  const full = makeTree();
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--build', full], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not empty/);
  } finally {
    cleanup(full);
  }
});

test('item 2: no web source imports a stripped file (a static import of one breaks the public build); optional reads use import.meta.glob', () => {
  const stripped = STRIP.map((p) => join(REPO, ...p.split('/')));
  const inStrip = (abs) => stripped.some((s) => abs === s || abs.startsWith(s + '/'));
  const hits = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (!['node_modules', 'brand-neo4j'].includes(e.name) && !e.name.startsWith('dist')) walk(p); }
      else if (/\.(ts|tsx|js|mjs|css)$/.test(e.name)) {
        const t = readFileSync(p, 'utf8');
        const specs = [
          ...t.matchAll(/\b(?:import|export)\s*(?:type\s+)?(?:[^'"`;()]*?\bfrom\s*)?["']([^"']+)["']/g),
          ...t.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
          ...t.matchAll(/@import\s+["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)/g),
        ].map((m) => m[1] ?? m[2]).filter((s) => s && s.startsWith('.'));
        for (const s of specs) if (inStrip(resolve(dirname(p), s.split('?')[0]))) hits.push(`${p.slice(WEB.length + 1)}: ${s}`);
      }
    }
  };
  for (const d of ['src', 'worker', 'scripts', 'e2e']) if (existsSync(join(WEB, d))) walk(join(WEB, d));
  walk(join(WEB, 'app'));
  hits.push(...['vite.config.ts', 'index.html'].filter((f) => existsSync(join(WEB, f)) && /from\s+["']\.\/brand-neo4j/.test(readFileSync(join(WEB, f), 'utf8'))));
  assert.deepEqual(hits, []);
});
