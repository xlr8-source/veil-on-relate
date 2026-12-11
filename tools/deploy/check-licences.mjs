// The deploy tool's licence check (WRANGLER-PIN-2, Orbit ruling). tools/deploy/package-lock.json holds wrangler and its tree, a
// build-and-deploy tool that is never part of the site. The web gate (web/src/licences.test.ts) stays as it is: MIT, Apache-2.0, BSD, ISC.
// Here the same rule holds, plus exactly 16 named dev-only exceptions. An exception matches by package name AND licence text, so a new
// package, a lookalike name or an exception whose licence changed all fail. Never edit EXCEPTIONS without the owner's word.
// Run: node tools/deploy/check-licences.mjs [lockfile]. Last line: deploy-licences: PASS|FAIL (n).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);

// The 16 named exceptions. 14 are sharp's image libraries (libvips, LGPL), used unmodified as a build tool (miniflare needs sharp) and
// never shipped in the site; @speed-highlight/core is CC0 and tslib is 0BSD.
const LGPL = 'LGPL-3.0-or-later';
export const EXCEPTIONS = Object.freeze({
  '@img/sharp-libvips-darwin-arm64': LGPL,
  '@img/sharp-libvips-darwin-x64': LGPL,
  '@img/sharp-libvips-linux-arm': LGPL,
  '@img/sharp-libvips-linux-arm64': LGPL,
  '@img/sharp-libvips-linux-ppc64': LGPL,
  '@img/sharp-libvips-linux-riscv64': LGPL,
  '@img/sharp-libvips-linux-s390x': LGPL,
  '@img/sharp-libvips-linux-x64': LGPL,
  '@img/sharp-libvips-linuxmusl-arm64': LGPL,
  '@img/sharp-libvips-linuxmusl-x64': LGPL,
  '@img/sharp-wasm32': `Apache-2.0 AND ${LGPL} AND MIT`,
  '@img/sharp-win32-arm64': `Apache-2.0 AND ${LGPL}`,
  '@img/sharp-win32-ia32': `Apache-2.0 AND ${LGPL}`,
  '@img/sharp-win32-x64': `Apache-2.0 AND ${LGPL}`,
  '@speed-highlight/core': 'CC0-1.0',
  tslib: '0BSD',
});

/** SPDX expression: true when it holds with every allowed id true and every other id false. Anything unparsable fails closed. */
export function licenceAllowed(expr) {
  if (!expr) return false;
  const tokens = expr.match(/\(|\)|[^\s()]+/g) ?? [];
  let pos = 0;
  const atom = () => {
    const t = tokens[pos++];
    if (t === undefined || t === ')' || t === 'AND' || t === 'OR') throw new Error('bad expression');
    if (t === '(') {
      const v = or();
      if (tokens[pos++] !== ')') throw new Error('unbalanced');
      return v;
    }
    return ALLOWED.has(t);
  };
  const and = () => {
    let v = atom();
    while (tokens[pos] === 'AND') (pos++, (v = atom() && v));
    return v;
  };
  const or = () => {
    let v = and();
    while (tokens[pos] === 'OR') (pos++, (v = and() || v));
    return v;
  };
  try {
    const v = or();
    return pos === tokens.length && v;
  } catch {
    return false;
  }
}

/** { total, excepted: names that passed only by exception, bad: ["name@version licence", ...] } */
export function checkLockfile(lock) {
  const bad = [];
  const excepted = [];
  let total = 0;
  for (const [path, p] of Object.entries(lock.packages ?? {})) {
    if (path === '') continue;
    total++;
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const licence = p.license ?? '';
    if (licenceAllowed(licence)) continue;
    if (Object.hasOwn(EXCEPTIONS, name) && EXCEPTIONS[name] === licence) excepted.push(name);
    else bad.push(`${name}@${p.version} ${licence || 'no licence'}`);
  }
  return { total, excepted, bad };
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2] ?? join(here, 'package-lock.json');
  const r = checkLockfile(JSON.parse(readFileSync(file, 'utf-8')));
  console.log(`deploy-licences: ${r.total} packages, ${r.excepted.length} by named exception`);
  for (const b of r.bad) console.log(`  refused: ${b}`);
  console.log(`deploy-licences: ${r.bad.length ? 'FAIL' : 'PASS'} (${r.bad.length})`);
  process.exit(r.bad.length ? 1 : 0);
}
