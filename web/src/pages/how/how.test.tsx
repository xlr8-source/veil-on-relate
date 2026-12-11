import { readFileSync } from 'node:fs';
import { renderToString } from 'preact-render-to-string';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { modeHref } from '../explore/modes';
import { L } from '../shared/layoutStrings';
import { linesOf, privacyLeaks, textOf, voiceViolations } from '../testkit';
import { How } from './How';
import { H } from './strings';

const facts = vi.hoisted(() => ({
  relate: '7711.7722.7733', makeTargets: [] as string[],
  counts: { companies: 7711, people: 7722, entities: 7733, holdings: 7744 },
  demoFile: { url: '/data/demo/relate-demo.rl', name: 'relate-demo.rl', bytes: 77550000, sha256: '7766'.repeat(16) },
}));
vi.mock('virtual:site-facts', () => ({ SITE_FACTS: facts }));

const page = () => renderToString(<How />);
const baseTargets = ['verify', 'parity-gate', 'fresh-clone-check'];
/** The commands the terminal shows, in order, read from the code elements that hold them. */
const shown = (html: string) => [...html.matchAll(/<code\b[^>]*\bdata-command="([^"]+)"/g)].map((match) => match[1]!);
/** The Trace steps: the ordered list of the trace section (the page's other lists are not steps). */
const traceSteps = (html: string) => html.slice(html.indexOf('data-section="trace"')).match(/<ol\b[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? '';
const repoFile = (name: string) => readFileSync(new URL(`../../../../${name}`, import.meta.url), 'utf8');

beforeEach(() => { facts.makeTargets = baseTargets; });

describe('How it works', () => {
  it('renders engine, runs and trace in order', () => {
    expect([...page().matchAll(/data-section="([^"]+)"/g)].map((match) => match[1]))
      .toEqual(['engine', 'numbers', 'runs', 'trace']);
  });

  it('fills every figure from site facts: the version in the tab station, and the four numbers tiles', () => {
    const html = page();
    expect(html).toContain(`Relate <span data-value="relate">${facts.relate}</span>`);
    const tile = (key: string) => html.match(new RegExp(`data-value="${key}">([^<]*)<`))?.[1];
    expect(tile('companies')).toBe('7,711');
    expect(tile('holdings')).toBe('7,744');
    expect(tile('size')).toBe('77.6');
    expect(tile('version')).toBe(facts.relate);
    expect(textOf(html)).toContain('These figures come from the demo file, its snapshot and the pinned Relate version at build time.');
    expect(textOf(html.replace(/<span\b[^>]*data-value="[^"]*"[^>]*>[^<]*<\/span>/g, ''))).not.toMatch(/\d/);
    const source = readFileSync(new URL('./strings.ts', import.meta.url), 'utf8');
    expect(source.replaceAll('SHA-256', '').replaceAll('Neo4j', '')).not.toMatch(/\d/);
  });

  it('lists only runnable commands and adds the Insights clause and link with its target', () => {
    const commands = (html: string) => shown(html).filter((c) => c.startsWith('make ')).map((c) => c.slice(5));
    const base = page();
    expect(commands(base)).toEqual(['verify']);
    expect(shown(base)).toEqual(['make verify']);
    expect(base).not.toContain('href="#/insights"');
    expect(textOf(base)).not.toMatch(/charts|insights-check/);
    facts.makeTargets = [...baseTargets, 'insights-check'];
    const html = page();
    expect(commands(html)).toEqual(['verify', 'insights-check']);
    expect(textOf(html)).toContain('Expected last line insights-check: PASS');
    expect(html).toContain('href="#/insights"');
    expect(textOf(html)).toContain('charts');
    facts.makeTargets = ['verify'];
    expect(commands(page())).toEqual(['verify']);
  });

  it('states that live Insights chart data requires a read-only tab store', () => {
    facts.makeTargets = [...baseTargets, 'insights-check'];
    expect(textOf(page())).toMatch(/needs a read-only tab store for live charts on Insights\b/);
  });

  it('uses the live label, tab name and link in the ordered Trace steps', () => {
    const html = page();
    const steps = traceSteps(html);
    expect(steps).toContain(`href="${modeHref('relate')}"`);
    const items = [...steps.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((match) => textOf(match[1]!));
    expect(items).toHaveLength(5);
    // OWNER-1018 P3-5: "How to explore" is only the tab list's aria-label, so the step no longer sends a sighted reader to a heading that is not there
    const first = [...steps.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)][0]![1]!.replace(/<[^>]+>/g, ''); // the sentence as read: textOf puts a space where a tag was
    expect(first).toBe(`Open Explore and press ${L.explore.tabs.relate}.`);
    expect(first).not.toContain(L.explore.tabsLabel);
    // OWNER-963: Trace has no question form any more; its steps follow the ownership report
    expect(items[1]).toContain('ownership report');
    expect(items.join(' ')).not.toMatch(/question form|pick a question|suggested companies/i);
  });

  it('tells the reader to pass the card parameters, because the copied Cypher carries them only in a comment', () => {
    const steps = traceSteps(page());
    const last = textOf([...steps.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].at(-1)?.[1] ?? '');
    expect(last).toContain('each parameter shown on the card');
    expect(last).not.toMatch(/\bpaste\b/i);
  });

  it('holds every visible line to the voice and privacy rules, including live Insights copy', () => {
    facts.makeTargets = [...baseTargets, 'insights-check'];
    const html = page();
    // a command is code, not prose: its flags are not dashes in a sentence (about.test.tsx does the same)
    for (const line of linesOf(html.replace(/<code\b[^>]*>[\s\S]*?<\/code>/g, ''))) expect(voiceViolations(line), line).toEqual([]);
    expect(privacyLeaks(textOf(html))).toEqual([]);
  });
});

describe('Run it yourself is a terminal (owner #695)', () => {
  it('shows every command in one terminal frame: a prompt sign, the command as code, and one Copy button that names it', () => {
    facts.makeTargets = [...baseTargets, 'insights-check'];
    const html = page();
    const runs = html.slice(html.indexOf('data-section="runs"'), html.indexOf('data-section="trace"'));
    expect(runs.match(/data-terminal="frame"/g)).toHaveLength(1);
    const rows = [...runs.matchAll(/<li\b[^>]*class="term-row"[\s\S]*?<\/li>/g)].map((match) => match[0]);
    expect(rows).toHaveLength(shown(html).length);
    for (const row of rows) {
      const command = row.match(/data-command="([^"]+)"/)![1]!;
      expect(row).toMatch(/<span class="term-prompt" aria-hidden="true">\$<\/span>/);
      expect(textOf(row.match(/<code\b[^>]*data-command[^>]*>([\s\S]*?)<\/code>/)![1]!)).toBe(command);
      const buttons = row.match(/<button\b[^>]*>/g) ?? [];
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).toContain('type="button"');
      expect(buttons[0]).toContain('data-control="copy-command"');
      expect(buttons[0]).toContain(`aria-label="${H.runs.copy} ${command}"`);
      expect(textOf(row.match(/<button\b[^>]*>([\s\S]*?)<\/button>/)![1]!)).toBe(H.runs.copy);
    }
  });

  it('invents no command and no flag: each one is a make target the Makefile has, or the install line the README shows before it', () => {
    facts.makeTargets = [...baseTargets, 'insights-check'];
    const makefile = repoFile('Makefile');
    const readme = repoFile('README.md');
    const commands = shown(page());
    expect(commands).toEqual(['make verify', 'npm --prefix web ci', 'make insights-check']);
    expect(readme).toContain('\nnpm --prefix web ci\nmake insights-check\n');   // the same two lines, in the same order, as the README's Verify Insights block
    for (const command of commands.filter((c) => c !== 'npm --prefix web ci')) {
      const target = command.match(/^make ([a-z-]+)$/)?.[1];
      expect(target, command).toBeTruthy();
      expect(makefile, command).toMatch(new RegExp(`^${target}:`, 'm'));
    }
  });

  it('says where to run them, in the words of AGENTS.md (the directory containing Makefile)', () => {
    expect(repoFile('AGENTS.md')).toContain('change into the directory containing `Makefile`');
    expect(textOf(page())).toContain(H.runs.where);
    expect(H.runs.where).toMatch(/Makefile/);
  });
});

describe('the page is a product page, not a text file (owner #694)', () => {
  it('opens with a hero: one h1, a lead, and the three places Relate runs drawn as a chain of links to their stations', () => {
    const html = page();
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const hero = html.slice(html.indexOf('data-how="hero"'), html.indexOf('data-how="stations"'));
    expect(hero).toContain('<h1');
    expect(textOf(hero)).toContain(H.engine.timing);
    // buttons, not #anchors: the address after # is the route (app/router.tsx), so an in-page anchor would leave the page
    expect(hero).not.toMatch(/href="#(?!\/)/);
    const hops = [...hero.matchAll(/<button\b[^>]*data-goto="([^"]+)"/g)].map((match) => match[1]);
    expect(hops).toEqual(['how-build', 'how-tab', 'how-terminal']);
    for (const id of hops) expect(html).toContain(`id="${id}"`);
  });

  it('every section has a visual: each station, the terminal and the Trace steps carry a drawing', () => {
    const html = page();
    const stations = [...html.matchAll(/<li\b[^>]*data-station="([^"]+)"[\s\S]*?<\/li>/g)];
    expect(stations.map((match) => match[1])).toEqual(['build', 'tab', 'terminal']);
    for (const [station] of stations) expect(station).toMatch(/class="how-art[ "]/);
    expect(html.slice(html.indexOf('data-section="trace"'))).toMatch(/class="how-art[ "]/);
  });

  it('shows the make verify prompt and its elapsed-time footer in the terminal station', () => {
    facts.makeTargets = [...baseTargets, 'insights-check'];
    const html = page();
    const station = html.match(/<li\b[^>]*data-station="terminal"[\s\S]*?<\/li>/)![0];
    const art = station.match(/<div\b[^>]*class="how-art how-art-terminal"[\s\S]*$/)![0];
    expect(art).toContain('data-art="terminal"');
    expect(art.match(/<i\b/g)).toHaveLength(3);
    const lines = [...art.matchAll(/<(?:p|div)\b[^>]*class="how-term-line[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/g)].map((m) => textOf(m[1]!));
    expect(lines[0]).toBe('$ make verify');
    expect(lines.slice(1)).toEqual(['OK', '…', 'Relate elapsed_ms: …']);
    // no bitmap, no bars standing in for text, and a terminal in the page does not become a second control
    expect(art).not.toMatch(/<img|how-bar|<button/);
    // The full command list still shows the separate Insights check and its expected last line.
    expect(textOf(html)).toContain('Expected last line insights-check: PASS');
  });

  it('headings go in order: one h1, then h2 sections, then h3 inside them, never a skipped level', () => {
    const levels = [...page().matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
    expect(levels[0]).toBe(1);
    levels.forEach((level, i) => { if (i > 0) expect(level - levels[i - 1]!).toBeLessThanOrEqual(1); });
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
  });

  it('a drawing is silent for a screen reader and holds no word of its own', () => {
    for (const art of page().match(/<(div|svg)\b[^>]*class="how-art[ "][^>]*>/g) ?? []) expect(art).toContain('aria-hidden="true"');
  });
});

it('lets the rail reach each station without a scroll-driven highlight', () => {
  const source = readFileSync(new URL('./How.tsx', import.meta.url), 'utf8');
  expect(source).toContain('card.scrollIntoView(');
  expect(source).not.toContain('IntersectionObserver');
  expect(page()).not.toMatch(/data-story|data-active|data-on/);
});

describe('how.css: the step 03 terminal', () => {
  const css = readFileSync(new URL('./how.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('is the dark terminal of the theme in both page themes, set in the code face, with the text selectable', () => {
    const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    expect(rule('.how-mini-term')).toMatch(/background:\s*var\(--relate-term\)/);
    expect(rule('.how-term-line')).toMatch(/font-family:\s*var\(--font-code\)/);
    expect(rule('.how-term-line')).not.toMatch(/user-select:\s*none/);
    expect(css).not.toMatch(/\.how-mini-term[^{]*\{[^}]*--p2/);
  });

  it('highlights only the hovered or keyboard-focused card drawing', () => {
    expect(css).toMatch(/\.how-station:hover \.how-art\s*\{[^}]*outline:\s*2px solid var\(--live-text\)/);
    expect(css).toMatch(/\.how-station:has\(:focus-visible\) \.how-art\s*\{[^}]*outline:/);
  });

  it('keeps the terminal at full opacity', () => {
    expect(css).not.toMatch(/\.how-(?:art-terminal|mini-term)[^{]*\{[^}]*opacity:/);
  });
});
