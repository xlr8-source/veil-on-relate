import { readFileSync } from 'node:fs';
import { renderToString } from 'preact-render-to-string';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ByodData } from 'virtual:site-facts';
import { PRODUCT_NAME } from '../../contracts/product';
import { installDom, mount, tick } from '../../genui/testdom';
import { P } from '../shared/strings';
import { linesOf, privacyLeaks, textOf, voiceViolations } from '../testkit';
import { About } from './About';

const facts = vi.hoisted(() => ({
  demoFile: {
    url: '/data/demo/relate-demo.rl', name: 'relate-demo.rl', bytes: 77550000, sha256: '7766'.repeat(16),
  },
  counts: { companies: 7711, people: 7722, entities: 7733, holdings: 7744 },
  makeTargets: [] as string[],
  docs: { disclosure: false, aiUse: false },
}));
vi.mock('virtual:site-facts', () => ({ SITE_FACTS: facts, BYOD_DATA: null }));

// Words that would claim earlier code, a history or a port is in the entry (OWNER-1008). The page copy and the docs both stay clear of them.
const ORIGIN_CLAIM = /\bported\b|git history|carried over|hero code|logo files|a font\b/i;
const ORIGIN_CLAIM_DOC = /\bported\b|git history|carried over|hero code|first commit|commit range|VEIL v1|copied unchanged from|no commit before/i;

// S1's schema and starter manifest shapes, with invented data. The page can be tested before S1 is available.
const starterFixture = {
  schema: {
    format: 'veil-byod-schema/1', source_sha256: 'a'.repeat(64),
    labels: { Company: ['id', 'name'], Entity: ['id'], Person: ['id', 'display'] },
    links: {
      CONTROLS: { from: ['Company', 'Entity', 'Person'], to: ['Company'], keys: ['id', 'share'] },
      MAYBE_SAME: { from: ['Person'], to: ['Person'], keys: ['id'] },
      OFFICER_OF: { from: ['Person'], to: ['Company'], keys: ['id', 'role'] },
    },
    meta: { label: 'Meta', keys: ['scope'] },
  },
  starter: {
    format: 'veil-starter/1', schema_sha256: 'b'.repeat(64),
    rl: { file: 'veil-starter.rl', bytes: 7777, sha256: 'c'.repeat(64) },
    cypher: { file: 'starter.cypher', sha256: 'd'.repeat(64) },
  },
} satisfies ByodData;

const page = () => renderToString(<About byod={starterFixture} />);
const withoutValues = (html: string) =>
  html.replace(/<(\w+)\b[^>]*\bdata-value="[^"]+"[^>]*>[\s\S]*?<\/\1>/g, '');

beforeEach(() => {
  facts.makeTargets = [];
  facts.docs = { disclosure: false, aiUse: false };
});

describe('About', () => {
  it('carries the licence line the raw README.txt had (CC0, said in words so the page holds no figure of its own), so the footer link to this page loses nothing (#953)', () => {
    const text = textOf(page());
    expect(text).toContain('free to use for any purpose, under the Creative Commons Zero licence');
  });
  it('renders the sections in order, with the exact fictional-data notice and the demo download', () => {
    const html = page();
    expect([...html.matchAll(/data-section="([^"]+)"/g)].map((match) => match[1]))
      .toEqual(['world', 'tiles', 'patterns', 'download', 'byod']);
    expect(textOf(html)).toContain(P.data_label.long);
    expect(html).toMatch(/<a\b[^>]*href="\/data\/demo\/relate-demo\.rl"[^>]*\bdownload/);
  });

  it('gets every displayed figure from the site facts or starterFixture', () => {
    const html = page();
    const values = Object.fromEntries([...html.matchAll(/<(\w+)\b[^>]*\bdata-value="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)]
      .map(([, , key, value]) => [key, textOf(value!)]));
    expect(values).toEqual({
      companies: '7,711', people: '7,722', entities: '7,733', holdings: '7,744',
      'demo-name': facts.demoFile.name,
      'demo-size': '77.55 MB, 77,550,000 bytes', 'demo-sha': facts.demoFile.sha256,
      'starter-size': '7,777 bytes',
    });
    expect(textOf(withoutValues(html))).toMatch(/SHA-256/);
    expect(textOf(withoutValues(html)).replaceAll('SHA-256', '')).not.toMatch(/\d/);
    const source = readFileSync(new URL('./strings.ts', import.meta.url), 'utf8');
    expect(source.replaceAll('SHA-256', '').replaceAll('Neo4j', '')).not.toMatch(/\d/);
  });

  it('builds the schema tables and both downloads from starterFixture', () => {
    const html = page();
    const tables = [...html.matchAll(/<table\b[\s\S]*?<\/table>/g)].map(([table]) => textOf(table));
    expect(tables).toEqual([
      'Company Properties id, name', 'Entity Properties id', 'Person Properties id, display',
      'Meta Properties scope', 'CONTROLS From Company, Entity, Person To Company Properties id, share',
      'MAYBE_SAME From Person To Person Properties id', 'OFFICER_OF From Person To Company Properties id, role',
    ]);
    for (const file of [starterFixture.starter.rl.file, starterFixture.starter.cypher.file]) {
      expect(html).toContain(`href="/data/starter/${file}" download`);
    }
    expect(renderToString(<About />)).not.toContain('data-section="byod"');
  });

  it('names the terminal guide by its real heading in AGENTS.md, with the product name read from its one source', () => {
    const guide = readFileSync(new URL('../../../../AGENTS.md', import.meta.url), 'utf8').match(/^# (.+)$/m)?.[1];
    expect(guide).toBe(`Verify ${PRODUCT_NAME} from the terminal`);
    expect(readFileSync(new URL('../../../../README.md', import.meta.url), 'utf8')).toContain('](AGENTS.md)');
    expect(textOf(page())).toContain(`The README links to “${guide}” in AGENTS.md.`);
  });

  it('shows the open command read-only, so the file keeps the size and SHA-256 shown beside it', () => {
    const command = page().match(/<code\b[^>]*data-command="(relate --database[^"]*)"/)?.[1] ?? '';
    expect(command).toBe(`relate --database ${facts.demoFile.name} --read-only`);
    const repoCommand = command.replace(facts.demoFile.name, `web/public${facts.demoFile.url}`);
    expect(readFileSync(new URL('../../../../README.md', import.meta.url), 'utf8')).toContain(`\`${repoCommand}\``);
  });

  it('is a product page, not a text file (owner #694): a hero with one h1, and a drawing in every section', () => {
    facts.makeTargets = ['insights-check', 'pack'];
    facts.docs = { disclosure: true, aiUse: true };
    const html = page();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const sections = [...html.matchAll(/<section\b[^>]*data-section="([^"]+)"[\s\S]*?<\/section>/g)];
    expect(sections.map((match) => match[1])).toEqual(['world', 'tiles', 'patterns', 'download', 'byod', 'disclosure']);
    for (const [section, id] of sections) expect(section, id).toMatch(/class="about-art[ "]/);
    for (const art of html.match(/<(div|svg|span)\b[^>]*class="about-art[ "][^>]*>/g) ?? []) expect(art).toContain('aria-hidden="true"');
  });

  it('draws one motif per pattern, named by its own term, and a mark per kind on the count tiles', () => {
    const html = page();
    const patterns = html.slice(html.indexOf('data-section="patterns"'), html.indexOf('data-section="download"'));
    expect([...patterns.matchAll(/data-motif="([^"]+)"/g)].map((match) => match[1])).toEqual(['chain', 'loop', 'offshore', 'nominee', 'agent']);
    expect(patterns.match(/<dt\b/g)).toHaveLength(5);
    const tiles = html.slice(html.indexOf('data-section="tiles"'), html.indexOf('data-section="patterns"'));
    expect([...tiles.matchAll(/data-tile="([^"]+)"/g)].map((match) => match[1])).toEqual(['companies', 'people', 'entities', 'holdings']);
  });

  it('headings go in order: one h1, then h2 sections, then h3 inside them, never a skipped level', () => {
    facts.makeTargets = ['insights-check', 'pack'];
    facts.docs = { disclosure: true, aiUse: true };
    const levels = [...page().matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
    expect(levels[0]).toBe(1);
    levels.forEach((level, i) => { if (i > 0) expect(level - levels[i - 1]!).toBeLessThanOrEqual(1); });
  });

  it('copies the displayed read-only and shell-ready own-data commands', async () => {
    facts.makeTargets = ['pack'];
    const writeText = vi.fn(async (_text: string) => {});
    const cleanup = installDom({ clipboard: { writeText } });
    try {
      const root = await mount(<About byod={starterFixture} />);
      const buttons = root.byAttr('data-control', 'copy-command');
      expect(buttons).toHaveLength(2);
      for (const button of buttons) button.click();
      await tick();
      const commands = writeText.mock.calls.map(([command]) => command);
      expect(commands).toEqual([
        `relate --database ${facts.demoFile.name} --read-only`,
        'make pack DB=your-file.rl',
      ]);
      expect(root.byAttr('data-command').map((code) => code.textContent)).toEqual(commands);
    } finally {
      cleanup();
    }
  });

  it('links to live Insights only when its Make target exists', () => {
    expect(page()).not.toContain('href="#/insights"');
    facts.makeTargets = ['insights-check'];
    expect(page()).toContain('href="#/insights"');
    expect(textOf(page())).toContain('See ownership and officer patterns on Insights');
  });

  it('shows the own-data instructions only when the pack target exists, and only true lines', () => {
    for (const targets of [[], ['site']]) {
      facts.makeTargets = targets;
      expect(textOf(page())).not.toMatch(/make pack|make\s+site|Upload your \.rl file/);
    }
    facts.makeTargets = ['pack'];
    const text = textOf(page());
    for (const line of ['make pack DB=your-file.rl', 'Replace your-file.rl with the path to your database.', 'Upload your .rl file', 'Back to the demo', 'The file is read in this tab. Nothing leaves your machine.']) {
      expect(text).toContain(line);
    }
    // Lines the build never backed: no site target, no data folder default, no second command.
    expect(text).not.toMatch(/make\s+site|data\/mine|in both\s+commands|Build the site/);
  });

  it('describes the data in the downloadable demo', () => {
    const text = textOf(page());
    expect(text).toContain('The demo uses real countries and nationalities.');
    expect(text).toContain('The people, companies, registration numbers and holdings are invented.');
    expect(text).not.toMatch(/second sample|Relate CLI builds|site reads that file/);
  });

  it('requires both disclosure docs and shows them as plain paths, never links', () => {
    for (const docs of [{ disclosure: false, aiUse: false }, { disclosure: true, aiUse: false }, { disclosure: false, aiUse: true }]) {
      facts.docs = docs;
      expect(page()).not.toContain('data-section="disclosure"');
    }
    facts.docs = { disclosure: true, aiUse: true };
    const local = page();
    expect(local).toContain('data-section="disclosure"');
    // OWNER-1008: the page says only what is in the entry. The idea, the name and the know-how came from the earlier project; no code or data did.
    // The sentence names no project, so it cannot follow a rename of PRODUCT_NAME (titleSource.test.ts) into a false claim.
    expect(textOf(local)).toContain('This app was built during the contest.');
    expect(textOf(local)).not.toContain('The code here was written during the contest');
    expect(textOf(local)).toContain("The idea, the name and the ownership know-how come from the author's earlier project. No code or data from it is in this repository.");
    expect(textOf(local)).not.toMatch(ORIGIN_CLAIM);
    const disclosure = readFileSync(new URL('../../../../docs/DISCLOSURE.md', import.meta.url), 'utf8');
    expect(disclosure).toContain('No code or data from it is in this repository.');
    // owner #1016: the page never links to a repo file. The two docs are plain paths in code style, whatever repository address is around
    // (the spread is a stale caller still passing the old repoUrl prop: it must change nothing).
    const withRepo = renderToString(<About byod={starterFixture} {...({ repoUrl: 'https://example.test/owner/repo' } as object)} />);
    for (const html of [local, withRepo]) {
      for (const path of ['docs/DISCLOSURE.md', 'docs/AI-USE.md']) expect(html).toContain(`<code>${path}</code>`);
      expect(html).not.toMatch(/href="[^"]*(\.md|\/blob\/|\/tree\/)/);
      expect(html).not.toMatch(/<a [^>]*><code>docs\//);
    }
  });

  it('OWNER-1008: the README and the docs say the same thing about origins and claim no earlier code, history or commit ranges', () => {
    const root = (f: string) => readFileSync(new URL(`../../../../${f}`, import.meta.url), 'utf8');
    const truth = 'No code or data from it is in this repository.';
    for (const f of ['README.md', 'docs/DISCLOSURE.md']) expect(root(f), f).toContain(truth);
    for (const f of ['README.md', 'docs/DISCLOSURE.md', 'docs/AI-USE.md', 'web/THIRD-PARTY.md']) {
      expect(root(f).match(ORIGIN_CLAIM_DOC) ?? [], f).toEqual([]);
    }
    // Courier Prime is a third-party font under the OFL, listed with the other fonts, and the origin text does not name it.
    expect(root('web/THIRD-PARTY.md')).toMatch(/Courier Prime[^\n]*OFL-1\.1/);
  });

  it('holds every prose clause to the voice and privacy rules, including conditional copy', () => {
    facts.makeTargets = ['insights-check', 'pack'];
    facts.docs = { disclosure: true, aiUse: true };
    const html = page();
    for (const line of linesOf(html.replace(/<code\b[^>]*>[\s\S]*?<\/code>/g, ''))) {
      for (const clause of line.split(': ')) expect(voiceViolations(clause), clause).toEqual([]);
    }
    expect(privacyLeaks(textOf(html))).toEqual([]);
  });
});
