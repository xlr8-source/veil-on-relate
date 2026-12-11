// Owner #1016: the UI never links to a file in the repository. Wherever a page or the Ask gate points to README.md, a docs/*.md file, LICENSE,
// .env.example or a data file, it shows the path as plain text in code style. Links to outside sites (Anthropic's console, Neo4j, Relate, the
// repository's front page, its security-advisory form) are not repo files and stay.
// This reads every user-facing source file, so a new link to a repo file, or a helper that builds a blob or tree address, fails here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = join(WEB, 'src');
const CONTRACTS = join(WEB, '..', 'contracts');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n === 'node_modules' ? [] : walk(p)) : [p];
  });
const isTest = (p: string) => /\.(test|spec|browser\.test)\.[a-z]+$/.test(p) || /testkit|testdom|testrig/.test(p);
const userFacing = [
  ...walk(SRC).filter((p) => /\.(ts|tsx)$/.test(p) && !isTest(p)),
  ...walk(CONTRACTS).filter((p) => /\.json$/.test(p)),
];

/** What a link to a repo file looks like in code: an href to a .md file, a blob or tree address, a raw file address, a markdown link to a .md file. */
const RULES: [string, RegExp][] = [
  ['an href to a .md file', /\bhref\s*[=:]\s*\{?[^>]*?\.md\b/],
  ['a repo blob or tree address', /\/(blob|tree)\/(main|master|HEAD|[0-9a-f]{7,40})\b|\/(blob|tree)\/\$\{|\/(blob|tree)\/['"`]/],
  ['a raw repo file address', /raw\.githubusercontent\.com/],
  ['a markdown link to a .md file', /\]\([^)\s]*\.md[^)]*\)/],
];
/** A line of code, not a comment: // and block-comment lines may name a path in prose. */
const isCode = (line: string) => !/^\s*(\/\/|\*|\/\*)/.test(line);

describe('no link to a repo file in user-facing code (owner #1016)', () => {
  it('reads the app source and the contracts, and finds files to read', () => {
    expect(userFacing.length).toBeGreaterThan(300);
    expect(userFacing.some((p) => p.endsWith('About.tsx'))).toBe(true);
    expect(userFacing.some((p) => p.endsWith('ui_text.json'))).toBe(true);
    expect(userFacing.some((p) => p.endsWith('ChatPanel.tsx'))).toBe(true);
  });

  for (const [what, re] of RULES) {
    it(`has ${what} nowhere`, () => {
      const hits: string[] = [];
      for (const p of userFacing) {
        readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (isCode(line) && re.test(line)) hits.push(`${relative(join(WEB, '..'), p)}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
      }
      expect(hits).toEqual([]);
    });
  }

  it('the rules bite: each one flags the link it is for, and not the outside links that stay', () => {
    const flagged = (line: string) => RULES.filter(([, re]) => re.test(line)).map(([w]) => w);
    expect(flagged('<a href={`${repo}/blob/main/${path}`}>x</a>')).toEqual(['a repo blob or tree address']);
    expect(flagged('<a class="x" href="docs/AI-USE.md">x</a>')).toEqual(['an href to a .md file']);
    expect(flagged("link: { href: 'README.md' }")).toEqual(['an href to a .md file']);
    expect(flagged('see [the notes](docs/DISCLOSURE.md) first')).toEqual(['a markdown link to a .md file']);
    expect(flagged('url: "https://raw.githubusercontent.com/o/r/main/LICENSE"')).toContain('a raw repo file address');
    expect(flagged('<a href="https://github.com/o/r/tree/main/docs">x</a>')).toEqual(['a repo blob or tree address']);
    // kept: outside sites that are not repo files
    for (const kept of [
      '<a href={KEY_GATE.consoleUrl} target="_blank">x</a>',
      '<a class="page-link" href={repoUrl} rel="noopener noreferrer">x</a>',
      '"corrections_link": "{repo_url}/security/advisories/new"',
      '<a href="#/explore?mode=relate">x</a>',
      '<a href="/data/demo/relate-demo.rl" download>x</a>',
      '<code>docs/DISCLOSURE.md</code>',
    ]) expect(flagged(kept), kept).toEqual([]);
  });
});
