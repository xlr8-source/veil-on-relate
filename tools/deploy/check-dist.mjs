// WRANGLER-PIN-2 (Orbit ruling): nothing from tools/deploy (wrangler and its tree) may end up in the built site output
// (web/dist-site, web/dist-public). It looks for deploy-only package names (in tools/deploy/package-lock.json but not in web/package-lock.json)
// as path segments and as node_modules paths inside any file, binary ones too, plus the words wrangler, workerd, miniflare and the path tools/deploy.
// Run: node tools/deploy/check-dist.mjs [--require] [folder ...]. Default folders: web/dist-site and web/dist-public (those that exist).
// --require makes a missing folder an error (the make targets that build a folder use it). Last line: deploy-dist: PASS|FAIL (n).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, '..', '..');
const names = (lock) => Object.keys(lock.packages ?? {}).filter((p) => p !== '').map((p) => p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf-8'));

/** Package names in the deploy lockfile and not in the web lockfile: unscoped names, plus the scopes (@img, @cloudflare ...) none of web's names use. */
export function deployOnlyNames(deployLock = join(here, 'package-lock.json'), webLock = join(REPO, 'web', 'package-lock.json')) {
  const web = new Set(names(readJson(webLock)));
  const out = new Set();
  for (const n of names(readJson(deployLock))) {
    if (web.has(n)) continue;
    out.add(n.startsWith('@') ? n.split('/')[1] : n);
  }
  out.add('wrangler');
  return out;
}

const WORDS = /wrangler|workerd|miniflare|tools\/deploy/i;

/** { problems, checked: folders, skipped: missing folders, files } */
export function checkDist(dirs, { require = false, deployNames = deployOnlyNames() } = {}) {
  const problems = [];
  const checked = [];
  const skipped = [];
  let files = 0;
  const pathRe = new RegExp(`node_modules/(?:@[\\w.-]+/)?(?:${[...deployNames].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`);
  for (const dir of dirs) {
    if (!existsSync(dir)) {
      if (require) problems.push(`${dir}: not found (build it first)`);
      else skipped.push(dir);
      continue;
    }
    checked.push(dir);
    const visit = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        const rel = relative(dir, p).split('\\').join('/');
        const segs = rel.split('/');
        const bad = segs.find((s, i) => {
          const stem = i === segs.length - 1 && !e.isDirectory() ? s.replace(/\.[^.]*$/, '') : s;
          return s === 'node_modules' || s === '.wrangler' || s === 'wrangler.toml' || deployNames.has(s) || deployNames.has(stem);
        });
        if (bad) {
          problems.push(`${dir}: ${rel}: path holds "${bad}"`);
          continue; // one line per bad path: do not list what is inside it
        }
        if (e.isDirectory()) {
          visit(p);
          continue;
        }
        if (!e.isFile()) {
          problems.push(`${dir}: ${rel}: not a plain file or folder`);
          continue;
        }
        files++;
        const text = readFileSync(p).toString('latin1');
        const hit = WORDS.exec(text) ?? pathRe.exec(text);
        if (hit) problems.push(`${dir}: ${rel}: holds "${hit[0]}"`);
      }
    };
    visit(dir);
  }
  return { problems, checked, skipped, files };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const require = args.includes('--require');
  const given = args.filter((a) => a !== '--require');
  const dirs = given.length ? given : [join(REPO, 'web', 'dist-site'), join(REPO, 'web', 'dist-public')];
  const r = checkDist(dirs, { require });
  for (const d of r.checked) console.log(`deploy-dist: checked ${d}`);
  for (const d of r.skipped) console.log(`deploy-dist: no such folder, skipped ${d}`);
  console.log(`deploy-dist: ${r.files} files`);
  for (const p of r.problems) console.log(`  ${p}`);
  console.log(`deploy-dist: ${r.problems.length ? 'FAIL' : 'PASS'} (${r.problems.length})`);
  process.exit(r.problems.length ? 1 : 0);
}
