// OWNER-1041 gallery: the 12 types (11 question types and the chart, type 13; the two Arabic ones went with OWNER-1065) x light and dark x the demo data and an uploaded file
// = 48 shots, drawn by the real page, measured in the page, with no live model call and no spend.
//
//   Offline by construction. Every request goes through one route policy (routeFor): the local server passes, the one Anthropic messages URL is answered
//   from the fixture's scripted turns (with CORS headers, as ai-key.spec.mjs does), and every other host is aborted and recorded. The key is a fake that
//   does not look like a real one. The real tools run on the real engine in the tab, so the binder, the page builders and Relate are exercised for real.
//
// Three tests:
//   1. the fixture is valid (always runs, no browser): shape, every id used in a turn is one the file has, every spec is small, no real key prefix.
//   2. the route policy aborts every route outside the local server (always runs).
//   3. the gallery itself. Skipped, with the reason, unless the site is built, a Chromium is installed and VEIL_GALLERY_OUT names a folder.
//
// Run on the merged candidate (the turns need company_profile with focus, the facts and compare spec blocks, and for type 13 the breakdown tool and the bars block):
//   npm run build:site
//   VEIL_CHROMIUM=/usr/bin/google-chrome VEIL_E2E_PORT=<free port> VEIL_GALLERY_OUT=<folder> node --test e2e/genui-gallery-1041.spec.mjs
// Narrower runs: VEIL_GALLERY_ONLY=01,08 (type numbers), VEIL_GALLERY_FILES=demo, VEIL_GALLERY_THEMES=light.
// Type 13 (chart): 13-chart-light-demo.png and so on. 13 on the demo is C01 (counts with an Others bar), on the upload C08 (shares). Each chart shot is also
// measured against the bars the fixture says it must draw (labels and figures), the smallest fill (3 px), the figures' end edge (1 px), the label lines (2),
// the fill and the Others edge against the ground (3:1) and the chart's height (360 px).
// Output: NN-slug-theme-file.png (the panel as seen), NN-slug-theme-file-full.png (the whole card, when it is taller than the panel), gallery.json
// (one entry per shot) and index.md (one line per shot). VEIL_DIST names another built site (default: dist-site).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/gallery-1041.json', import.meta.url), 'utf8'));
const DIST = process.env.VEIL_DIST ? process.env.VEIL_DIST : join(WEB, 'dist-site');
const PORT = Number(process.env.VEIL_E2E_PORT || 4979);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = 'https://api.anthropic.com/v1/messages';
const OUT = process.env.VEIL_GALLERY_OUT;
const chrome = process.env.VEIL_CHROMIUM;
const VIEWPORT = { width: 1736, height: 1075 };
const FILES = FIXTURE.matrix.files;
// a narrower run for a smoke test or one re-shot: VEIL_GALLERY_ONLY=01,08 (type numbers), VEIL_GALLERY_FILES=demo, VEIL_GALLERY_THEMES=light. Unset: all 48.
const pick = (name, all) => (process.env[name] ? all.filter((x) => process.env[name].split(',').includes(x)) : all);
const THEMES = FIXTURE.matrix.themes;
/** A single word left alone on the LAST line of a text (an orphan) is counted on its own and does not fail a shot; a single word on any earlier line does (word per line). */
const ORPHANS_FAIL = false;

/** What the mocked browser may reach: 'local' (this server, data: and blob:), 'api' (the one Anthropic messages URL), or 'abort' (everything else). */
export function routeFor(href, method, origin = ORIGIN) {
  let u;
  try { u = new URL(href); } catch { return 'abort'; }
  if (u.origin === origin || u.protocol === 'data:' || u.protocol === 'blob:') return 'local';
  if (href === API && (method === 'POST' || method === 'OPTIONS')) return 'api';
  return 'abort';
}

// ---- 1. the fixture ----
const TOOLS = new Set([...JSON.parse(readFileSync(join(REPO, 'contracts/agent/chat.json'), 'utf8')).tools.map((t) => t.name), 'company_profile', 'breakdown']);
const SPEC_BLOCKS = new Set(['heading', 'stat', 'ranked', 'table', 'chain', 'owner', 'company', 'facts', 'compare', 'bars']);
const BREAKDOWN_BY = new Set(['country', 'sector', 'status', 'year', 'depth', 'address']);

/** The bars a chart shot must draw, as the page prints them: the label, and the figure (a share to one decimal, or the count with en-GB grouping). */
export function expectedBars(bars) {
  return bars.items.map((b) => ({
    label: b.label,
    text: bars.mode === 'share' ? `${(b.value / bars.whole * 100).toFixed(1)}%` : b.value.toLocaleString('en-GB'),
    others: b.others === true,
  }));
}
const idsOf = (file) => new Set(Object.values(FIXTURE.files[file].ids));

test('OWNER-1041 gallery: the fixture is valid (shape, ids, small specs, no real key)', () => {
  assert.equal(FIXTURE.format, 'veil-gallery-1041/1');
  assert.deepEqual(FILES, ['demo', 'upload']);
  assert.deepEqual(FIXTURE.types.map((t) => t.n), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '13']);
  assert.equal(FIXTURE.types.length * THEMES.length * FILES.length, FIXTURE.matrix.shots);
  assert.equal(FIXTURE.matrix.shots, 48, '12 types, x 2 themes x 2 files');
  const real = ['sk', 'ant'].join('-'); // the prefix of a real key, never written whole in this repo's gallery files
  assert.ok(!FIXTURE.key.includes(real) && !FIXTURE.key.startsWith('sk-'), 'the key is a fake that does not look real');
  assert.ok(FIXTURE.key.length > 10, 'long enough for the key dialog');
  assert.ok(!readFileSync(new URL('./fixtures/gallery-1041.json', import.meta.url), 'utf8').includes(real));
  assert.ok(!readFileSync(fileURLToPath(import.meta.url), 'utf8').includes(real));
  for (const file of FILES) {
    const f = FIXTURE.files[file];
    assert.ok(f.queries.length > 0 && f.queries.every((q) => q.includes('relate query') && q.includes('--read-only') && q.startsWith('RELATE_TELEMETRY=off')), `${file}: ids come from read-only Relate CLI queries`);
    if (f.file) assert.ok(existsSync(join(REPO, f.file)), `${file}: ${f.file} exists`);
  }
  for (const t of FIXTURE.types) {
    for (const file of FILES) {
      const shot = t.shots[file];
      assert.ok(shot && typeof shot.question === 'string' && shot.question.trim() !== '', `${t.n} ${file}: a question`);
      assert.ok([...shot.question].length <= 300, `${t.n} ${file}: a question is at most 300 characters`);
      assert.ok(Array.isArray(shot.turns), `${t.n} ${file}: turns`);
      const known = idsOf(file);
      let presents = 0;
      for (const [i, turn] of shot.turns.entries()) {
        const where = `${t.n} ${file} turn ${i + 1}`;
        assert.equal(Object.keys(turn).length, 1, `${where}: one of tool, present or text`);
        if (turn.tool) {
          assert.ok(TOOLS.has(turn.tool.name), `${where}: ${turn.tool.name} is a tool of the contract`);
          if (turn.tool.input.id !== undefined) assert.ok(known.has(turn.tool.input.id), `${where}: id ${turn.tool.input.id} is in ${file}'s ids`);
          if (turn.tool.name === 'breakdown') assert.ok(BREAKDOWN_BY.has(turn.tool.input.by) && Object.keys(turn.tool.input).length === 1, `${where}: breakdown takes one \`by\` of the contract`);
        } else if (turn.present) {
          presents++;
          const text = JSON.stringify(turn.present);
          assert.ok(text.length <= 1000, `${where}: a spec is at most 1,000 characters (${text.length})`);
          assert.ok((turn.present.blocks ?? []).length <= 4, `${where}: at most 4 blocks`);
          for (const b of turn.present.blocks ?? []) assert.ok(SPEC_BLOCKS.has(b.k), `${where}: block ${b.k}`);
          assert.equal(turn.present.v, 1);
          assert.ok(turn.present.lead && typeof turn.present.lead.t === 'string' && [...turn.present.lead.t].length <= 180, `${where}: a lead of at most 180 characters`);
          assert.ok(!/\d/.test(turn.present.lead.t.replace(/\{\d\}/g, '')), `${where}: no digit in a lead (every figure goes in a hole)`);
          assert.equal((turn.present.lead.t.match(/\{\d\}/g) ?? []).length, turn.present.lead.s.length, `${where}: every hole has a slot`);
        } else assert.equal(typeof turn.text, 'string', `${where}: a text turn`);
      }
      assert.ok(presents <= 1, `${t.n} ${file}: at most one present`);
      if (shot.bars) {
        const where = `${t.n} ${file} bars`;
        const want = expectedBars(shot.bars);
        const spec = shot.turns.find((x) => x.present)?.present;
        const block = (spec?.blocks ?? []).find((b) => b.k === 'bars');
        assert.ok(block, `${where}: the present turn holds a bars block`);
        assert.equal(block.as === 'share' ? 'share' : 'count', shot.bars.mode, `${where}: the spec asks for the mode the bars expect`);
        assert.ok(want.length >= 2 && want.length <= 9, `${where}: 2 to 9 bars (8 and Others at most)`);
        assert.equal(new Set(want.map((b) => b.label)).size, want.length, `${where}: labels are unique`);
        assert.ok(want.every((b) => b.label.trim() !== '' && shot.bars.items.every((i) => Number.isInteger(i.value) && i.value >= 1)), `${where}: every label is named and every value is a whole number of 1 or more`);
        assert.ok(want.filter((b) => b.others).length <= 1 && (want.find((b) => b.others) === undefined || want.at(-1).others), `${where}: Others is one bar, last`);
        if (shot.bars.mode === 'share') assert.equal(shot.bars.items.reduce((a, i) => a + i.value, 0), shot.bars.whole, `${where}: shares are of one whole, and the bars add up to it`);
        else assert.equal(shot.bars.whole, null, `${where}: counts have no whole`);
      } else assert.ok(t.n !== '13', `${t.n} ${file}: a chart shot lists the bars it must draw`);
    }
  }
  // every id is shaped like a node id
  for (const file of FILES) {
    for (const [name, id] of Object.entries(FIXTURE.files[file].ids)) assert.ok(/^[cpe]:[A-Z]+\d+$/.test(id), `${file}: ${name} -> ${id} is an id`);
  }
});

test('OWNER-1041 gallery: every name and id in the fixture is what the file holds (Relate CLI, read only)', { skip: spawnSync('relate', ['--version'], { encoding: 'utf8' }).status === 0 ? false : 'relate CLI not on PATH' }, () => {
  for (const file of FILES) {
    const f = FIXTURE.files[file];
    const db = join(REPO, f.source);
    for (const [name, id] of Object.entries(f.ids)) {
      const r = spawnSync('relate', ['query', '--database', db, '--read-only', '--jsonl', '--param', `id=${id}`, 'MATCH (n {id: $id}) RETURN coalesce(n.name, n.display) AS name'], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } });
      assert.equal(r.status, 0, `${file} ${id}: ${r.stderr}`);
      assert.equal(JSON.parse(r.stdout.trim().split('\n')[0]).name, name, `${file}: ${id} is ${name}`);
    }
  }
});

// ---- 2. the route policy ----
test('OWNER-1041 gallery: every route outside the local server is aborted, and only the one API URL is mocked', () => {
  for (const href of [
    'https://fonts.googleapis.com/css2?family=Inter', 'https://fonts.gstatic.com/s/x.woff2', 'https://api.anthropic.com/v1/complete', 'https://api.anthropic.com/v1/messages?x=1',
    'https://api.anthropic.com.evil.test/v1/messages', 'http://api.anthropic.com/v1/messages', 'https://example.com/', 'http://169.254.169.254/latest/meta-data', 'ws://127.0.0.1:1/socket',
    `http://127.0.0.1:${PORT + 1}/`, `http://localhost:${PORT}/`, `${ORIGIN}.evil.test/`, 'ftp://example.com/x', 'not a url', '',
  ]) assert.equal(routeFor(href, 'GET'), 'abort', href);
  assert.equal(routeFor(API, 'GET'), 'abort', 'the API URL answers POST and its preflight only');
  assert.equal(routeFor(API, 'POST'), 'api');
  assert.equal(routeFor(API, 'OPTIONS'), 'api');
  assert.equal(routeFor(`${ORIGIN}/assets/x.js`, 'GET'), 'local');
  assert.equal(routeFor('data:text/plain,hi', 'GET'), 'local');
  assert.equal(routeFor('blob:http://127.0.0.1/abc', 'GET'), 'local');
});

// ---- 3. the gallery ----
const skip = !OUT ? 'set VEIL_GALLERY_OUT to the output folder' : !existsSync(join(DIST, 'index.html')) ? 'run npm run build:site first (or set VEIL_DIST)' : !chrome || !existsSync(chrome) ? 'set VEIL_CHROMIUM to an installed Chromium binary' : false;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, content-type',
};
const message = (stop_reason, content) => ({ id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', stop_reason, content, usage: { input_tokens: 1, output_tokens: 1 } });
/** One scripted turn as the Anthropic messages body. */
function reply(turn, n) {
  if (turn.tool) return message('tool_use', [{ type: 'tool_use', id: `toolu_gallery_${n}`, name: turn.tool.name, input: turn.tool.input }]);
  if (turn.present) return message('tool_use', [{ type: 'tool_use', id: `toolu_gallery_${n}`, name: 'present', input: { spec: JSON.stringify(turn.present) } }]);
  return message('end_turn', [{ type: 'text', text: turn.text }]);
}

/** Measured in the page, on the newest card. Self-contained: it is serialised into the browser. */
function measureShot({ widthMin, widthMax }) {
  const answers = [...document.querySelectorAll('#explore-panel-ai [data-role="answer"]')];
  const answer = answers.at(-1);
  const card = answer?.querySelector('[data-genui="composed"]');
  if (!card) return { missing: true };
  const panel = document.querySelector('#explore-panel-ai');
  const thread = document.querySelector('#explore-panel-ai .chat-thread');
  const bubble = [...document.querySelectorAll('#explore-panel-ai [data-role="user"] .chat-bubble')].at(-1);
  const rgb = (c) => { const n = c.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0.5) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  const hidden = (el) => { const cs = getComputedStyle(el); return cs.display === 'none' || cs.visibility === 'hidden' || (cs.clipPath !== 'none' && cs.position === 'absolute'); };
  const visible = (el) => { for (let e = el; e && e !== card.parentElement; e = e.parentElement) if (hidden(e)) return false; return true; };
  const all = [...card.querySelectorAll('*')].filter(visible);

  let minFont = 999, minText = 999;
  for (const e of all) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '')) continue;
    const cs = getComputedStyle(e);
    minFont = Math.min(minFont, parseFloat(cs.fontSize));
    minText = Math.min(minText, ratio(rgb(cs.color), bgOf(e)));
  }
  // state edges and bars (3:1): the flag rule, the weak tag and the bar fill against its track. Surface hairlines are decorative and are not counted.
  let minEdge = null;
  const edge = (a, b) => { const r = ratio(a, b); minEdge = minEdge === null ? r : Math.min(minEdge, r); };
  for (const e of card.querySelectorAll('.gu-cv-flag')) edge(rgb(getComputedStyle(e).borderInlineStartColor), bgOf(e.parentElement));
  for (const e of card.querySelectorAll('.gu-cv-tag')) edge(rgb(getComputedStyle(e).borderTopColor), bgOf(e.parentElement));
  // a bar's fill against the ground; the Others bar is a soft tint, so its 1.5 px inset edge (a box shadow) is what is counted
  for (const e of card.querySelectorAll('.gu-cv-fill')) {
    const cs = getComputedStyle(e);
    edge(rgb(e.classList.contains('is-others') ? (cs.boxShadow.match(/rgba?\([^)]*\)/)?.[0] ?? cs.backgroundColor) : cs.backgroundColor), bgOf(e.parentElement));
  }

  // words per line, for every text of 4 or more words (a word is on the line its first box sits on)
  const lineCounts = [];
  let single = 0, orphans = 0, texts = 0;
  // (a side's name inside a compare value is measured on its own: the value under it is a line of its own by design)
  // (a chart row is measured by its label alone: the bar and the figure are not words in a line)
  for (const e of card.querySelectorAll('p, dt, dd, h3, h4, h5, figcaption, li:not(.gu-cv-bars-row), .gu-cv-bars-label, .gu-cv-name, .gu-cv-figure, .gu-cv-side, .gu-cv-fact-side, .gu-cell-name, .gu-hop-name')) {
    if (!visible(e) || e.querySelector('p, li, dd, dt')) continue;
    const tops = [];
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim() || !visible(n.parentElement) || n.parentElement.closest('.gu-cv-fact-side') !== e.closest('.gu-cv-fact-side')) continue;
      for (const m of n.textContent.matchAll(/\S+/g)) {
        const rg = document.createRange();
        rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
        const r = rg.getClientRects()[0];
        if (r) tops.push(Math.round(r.top / 3));
      }
    }
    if (tops.length < 4) continue;
    texts++;
    const lines = new Map();
    for (const t of tops) lines.set(t, (lines.get(t) ?? 0) + 1);
    const per = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    lineCounts.push(...per);
    single += per.slice(0, -1).filter((c) => c === 1).length;
    if (per.length > 1 && per.at(-1) === 1) orphans++;
  }
  const sorted = [...lineCounts].sort((a, b) => a - b);
  const median = sorted.length ? (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2 : null;

  // a chart: every row's label, figure, fill and track, so the node side can check them against the bars the fixture says it must draw
  let bars = null;
  const chart = card.querySelector('.gu-cv-bars');
  if (chart) {
    let fillContrast = null, othersEdge = null;
    const rows = [...chart.querySelectorAll('.gu-cv-bars-row')].map((li) => {
      const label = li.querySelector('.gu-cv-bars-label');
      const track = li.querySelector('.gu-cv-bars-track');
      const fill = li.querySelector('.gu-cv-fill');
      const figure = li.querySelector('.gu-cv-bars-fig');
      const others = li.classList.contains('is-others');
      const range = document.createRange();
      range.selectNodeContents(label);
      const tops = new Set();
      for (const r of range.getClientRects()) if (r.height > 0) tops.add(Math.round(r.top / 4));
      if (fill) {
        const cs = getComputedStyle(fill);
        if (others) { const e = cs.boxShadow.match(/rgba?\([^)]*\)/)?.[0]; if (e) othersEdge = Math.min(othersEdge ?? 99, ratio(rgb(e), bgOf(track))); }
        else fillContrast = Math.min(fillContrast ?? 99, ratio(rgb(cs.backgroundColor), bgOf(track)));
      }
      return { label: label.textContent.trim(), text: figure.textContent.trim(), others, fillPx: fill ? fill.getBoundingClientRect().width : 0, trackPx: track.getBoundingClientRect().width, figureRight: figure.getBoundingClientRect().right, labelLines: tops.size, aria: li.getAttribute('aria-label') };
    });
    const rights = rows.map((r) => r.figureRight);
    bars = {
      mode: chart.getAttribute('data-mode'), count: rows.length, rows, minFillPx: Math.min(...rows.map((r) => r.fillPx)), figureSpreadPx: Math.max(...rights) - Math.min(...rights),
      maxLabelLines: Math.max(...rows.map((r) => r.labelLines)), fillContrast: fillContrast === null ? null : Math.round(fillContrast * 100) / 100, othersEdge: othersEdge === null ? null : Math.round(othersEdge * 100) / 100,
      heightPx: Math.round(chart.getBoundingClientRect().height), buttons: chart.querySelectorAll('button.gu-cv-bars-hit').length,
    };
  }

  const cr = card.getBoundingClientRect();
  const sections = [...card.querySelectorAll('.gu-cv-sec > .gu-cv-group-title')].map((h) => h.textContent.trim());
  const kinds = [];
  const has = (sel, name) => { if (card.querySelector(sel)) kinds.push(name); };
  has('.gu-cv-tiles', 'tiles'); has('.gu-cv > .gu-cv-stat', 'stat'); has('.gu-cv-facts:not(.is-compare)', 'facts'); has('.gu-cv-facts.is-compare', 'compare'); has('.gu-chain', 'chain');
  has('.gu-cv-bars', 'bars'); has('.gu-cv-list:not(.gu-cv-flag .gu-cv-list)', 'list'); has('.gu-cv-group', 'groups'); has('.gu-cv-table', 'table'); has('.gu-cv-flags', 'flags'); has('.gu-cv-next', 'next'); has('.gu-cv-footer', 'footer');
  const outsideEls = all.filter((e) => !e.closest('.gu-cv-scroll')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > cr.right + 1 || r.left < cr.left - 1); }).map((e) => `${e.localName}.${[...e.classList].join('.')}`);
  const overflowPx = Math.max(card.scrollWidth - card.clientWidth, panel.scrollWidth - panel.clientWidth, thread ? thread.scrollWidth - thread.clientWidth : 0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const cs = getComputedStyle(card);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  return {
    sections, partKinds: kinds, texts, minWordsPerLine: sorted[0] ?? null, medianWordsPerLine: median, singleWordLines: single, orphanLines: orphans,
    overflowPx, outsideElements: outsideEls, minFontPx: minFont === 999 ? null : minFont, minTextContrast: minText === 999 ? null : Math.round(minText * 100) / 100,
    minEdgeContrast: minEdge === null ? null : Math.round(minEdge * 100) / 100,
    couldNotBeDrawn: /could not be drawn/i.test(answer.textContent ?? ''), chips: card.querySelectorAll('.gu-cv-chip, .gu-cv-chip-plain').length, chipsAreButtons: card.querySelectorAll('.gu-cv-chip').length,
    card: { lang: card.getAttribute('lang'), dir: card.getAttribute('dir'), direction: cs.direction }, bubble: bubble ? { lang: bubble.getAttribute('lang'), dir: bubble.getAttribute('dir'), direction: getComputedStyle(bubble).direction } : null,
    widths: { card: Math.round(cr.width * 10) / 10, content: Math.round((cr.width - padX) * 10) / 10, ok: cr.width - padX >= widthMin && cr.width - padX <= widthMax },
    cardHeight: Math.round(cr.height), threadHeight: thread ? Math.round(thread.clientHeight) : null,
    bars,
  };
}

function judge(m, shot) {
  const pass = {
    noSidewaysOverflow: m.overflowPx <= 0 && m.outsideElements.length === 0,
    noSingleWordLines: m.singleWordLines === 0 && (!ORPHANS_FAIL || m.orphanLines === 0),
    medianWordsPerLine: m.medianWordsPerLine === null || m.medianWordsPerLine >= 3,
    smallestFont13: m.minFontPx === null || m.minFontPx >= 13,
    textContrast45: m.minTextContrast === null || m.minTextContrast >= 4.5,
    edgeContrast3: m.minEdgeContrast === null || m.minEdgeContrast >= 3,
    drawn: !m.couldNotBeDrawn,
    noOutsideHosts: m.outsideHosts.length === 0,
  };
  if (shot.bars) {
    // a chart: the bars the fixture says it must draw (labels, figures, Others last), a scale from zero, and the chart rules of the design (7.8)
    const want = expectedBars(shot.bars);
    const got = m.bars;
    const max = Math.max(...shot.bars.items.map((i) => i.value));
    pass.barsDrawn = !!got && got.count === want.length;
    pass.barsMatch = !!got && got.mode === shot.bars.mode && got.rows.length === want.length && got.rows.every((r, i) => r.label === want[i].label && r.text === want[i].text && r.others === want[i].others);
    pass.barsZeroBaseline = !!got && got.rows.length === want.length && got.rows.every((r, i) => Math.abs(r.fillPx - Math.max(3, shot.bars.items[i].value / max * r.trackPx)) <= 1.5);
    pass.barsSmallestFill3px = !!got && got.minFillPx >= 3;
    pass.barsFiguresAligned = !!got && got.figureSpreadPx <= 1;
    pass.barsLabels2Lines = !!got && got.maxLabelLines <= 2;
    pass.barsContrast3 = !!got && got.fillContrast !== null && got.fillContrast >= 3 && (want.some((b) => b.others) ? got.othersEdge !== null && got.othersEdge >= 3 : got.othersEdge === null);
    pass.barsHeight360 = !!got && got.heightPx <= 360;
  }
  return { pass, ok: Object.values(pass).every(Boolean) };
}

test('OWNER-1041 gallery: 48 shots of the 12 question types, both themes, both files', { skip, timeout: 3_600_000 }, async () => {
  const { chromium } = await import(process.env.VEIL_PLAYWRIGHT || 'playwright-core');
  mkdirSync(OUT, { recursive: true });
  const server = await startServer({ dist: DIST, port: PORT });
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const shots = [];
  const outsideAll = new Set();
  const consoleErrors = [];
  try {
    for (const file of pick('VEIL_GALLERY_FILES', FILES)) {
      for (const theme of pick('VEIL_GALLERY_THEMES', THEMES)) {
        const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block', userAgent: 'Mozilla/5.0' });
        // the page takes its theme from <html data-theme>; the init script sets it before the first render (the colour scheme above matches it)
        await context.addInitScript((t) => {
          const set = () => { document.documentElement.dataset.theme = t; };
          if (document.documentElement) set();
          else new MutationObserver((_, w) => { if (document.documentElement) { w.disconnect(); set(); } }).observe(document, { childList: true });
        }, theme);
        const run = { turns: [], at: 0, outside: [], apiCalls: 0, unscripted: 0 };
        await context.route('**/*', async (route) => {
          const req = route.request();
          const verdict = routeFor(req.url(), req.method());
          if (verdict === 'local') return route.continue();
          if (verdict === 'api') {
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
            run.apiCalls++;
            const turn = run.turns[run.at++];
            if (!turn) run.unscripted++;
            return route.fulfill({ status: 200, headers: CORS, json: turn ? reply(turn, run.at) : message('end_turn', [{ type: 'text', text: 'Done.' }]) });
          }
          run.outside.push(req.url());
          outsideAll.add(new URL(req.url(), 'http://x').host || req.url());
          return route.abort();
        });
        const page = await context.newPage();
        page.on('pageerror', (e) => consoleErrors.push(`${file} ${theme}: ${e}`));
        await page.goto(`${ORIGIN}/#/explore`, { waitUntil: 'load' });
        await page.locator('[data-testid="graph-stage"] canvas').first().waitFor({ timeout: 90_000 });
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme, 'the page is in the theme the shot names');
        if (file === 'upload') {
          await page.locator('input[type="file"]').first().setInputFiles(join(REPO, FIXTURE.files.upload.file));
          await page.waitForFunction(() => [...document.querySelectorAll('[data-control="file-menu"]')].some((e) => /second-demo\.rl/.test(e.textContent ?? '')), null, { timeout: 180_000 });
        }
        // the fake key, through the key dialog, as a visitor would
        await page.locator('[data-chat="key-add"]').click();
        await page.locator('[data-chat="key-dialog"] input').fill(FIXTURE.key);
        await page.locator('[data-chat="key-save"]').click();
        const field = page.locator('#explore-panel-ai .chat-text');
        await field.waitFor({ timeout: 60_000 });

        for (const t of FIXTURE.types.filter((x) => pick('VEIL_GALLERY_ONLY', [x.n]).length > 0)) {
          const shot = t.shots[file];
          const name = `${t.n}-${t.slug}-${theme}-${file}`;
          if (await page.locator('#explore-panel-ai [data-chat="turn"]').count() > 0) {
            await page.getByRole('button', { name: 'New case', exact: true }).click();
            await page.locator('#explore-panel-ai [data-chat="turn"]').first().waitFor({ state: 'detached', timeout: 30_000 });
          }
          run.turns = shot.turns; run.at = 0; run.outside = []; run.unscripted = 0; run.apiCalls = 0;
          await page.waitForFunction(() => { const f = document.querySelector('#explore-panel-ai .chat-text'); return f && !f.disabled && !f.readOnly; }, null, { timeout: 60_000 });
          await field.fill(shot.question);
          await field.press('Enter');
          await page.locator('#explore-panel-ai [data-genui="composed"]').last().waitFor({ timeout: 90_000 });
          await page.waitForFunction(() => !document.querySelector('#explore-panel-ai [data-chat="pending"]'), null, { timeout: 60_000 });
          await page.waitForTimeout(300);

          const m = await page.evaluate(measureShot, { widthMin: 369, widthMax: 401 });
          assert.ok(!m.missing, `${name}: no composed card was drawn for "${shot.question}"`);
          assert.ok(m.widths.ok, `${name}: the card's content box is ${m.widths.content} px wide, not 385 +/- 16: the panel is not at its default width at ${VIEWPORT.width} x ${VIEWPORT.height}. Stop here and fix the setup, not the card.`);
          m.outsideHosts = [...run.outside];
          m.apiCalls = run.apiCalls;
          m.unscriptedCalls = run.unscripted;

          const panel = page.locator('#explore-panel-ai');
          await panel.screenshot({ path: join(OUT, `${name}.png`) });
          let full = null;
          if (m.cardHeight > m.threadHeight) {
            // the card is taller than the panel shows: give the window the height it needs, shoot the card from its top, and put the window back
            await page.setViewportSize({ width: VIEWPORT.width, height: Math.min(VIEWPORT.height + m.cardHeight + 200, 8000) });
            const card = page.locator('#explore-panel-ai [data-genui="composed"]').last();
            await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
            await card.screenshot({ path: join(OUT, `${name}-full.png`) });
            full = `${name}-full.png`;
            await page.setViewportSize(VIEWPORT);
          }
          const verdict = judge(m, shot);
          shots.push({ file: `${name}.png`, full, n: t.n, slug: t.slug, theme, source: file, question: shot.question, ...m, ...verdict });
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const contacted = [...outsideAll];
  writeFileSync(join(OUT, 'gallery.json'), JSON.stringify({ viewport: VIEWPORT, shots: shots.length, ok: shots.every((s) => s.ok), outsideHostsContacted: contacted, orphansFail: ORPHANS_FAIL, entries: shots }, null, 1));
  const lines = shots.map((s) => `- ${s.file}${s.full ? ` (+ ${s.full})` : ''} | ${s.question} | ${s.ok ? 'PASS' : 'FAIL'} ${Object.entries(s.pass).filter(([, v]) => !v).map(([k]) => k).join(' ')} | sections: ${s.sections.join(' / ') || 'none'} | parts: ${s.partKinds.join(' ')} | min font ${s.minFontPx} px, text contrast ${s.minTextContrast}, edge contrast ${s.minEdgeContrast ?? 'none'}, words per line min ${s.minWordsPerLine} median ${s.medianWordsPerLine}, single-word lines ${s.singleWordLines}, orphans ${s.orphanLines}, overflow ${s.overflowPx} px, chips ${s.chips}${s.bars ? `, bars ${s.bars.count} (smallest fill ${Math.round(s.bars.minFillPx * 10) / 10} px, figures within ${Math.round(s.bars.figureSpreadPx * 10) / 10} px, label lines ${s.bars.maxLabelLines}, fill contrast ${s.bars.fillContrast}, Others edge ${s.bars.othersEdge ?? 'none'}, chart ${s.bars.heightPx} px tall)` : ''}`);
  writeFileSync(join(OUT, 'index.md'), `# OWNER-1041 gallery\n\n${shots.length} shots at ${VIEWPORT.width} x ${VIEWPORT.height}. A single-word last line (an orphan) is counted apart and does not fail a shot; a single word on any earlier line does.\nOutside hosts contacted: ${contacted.length === 0 ? 'none' : contacted.join(', ')}.\n\n${lines.join('\n')}\n`);
  assert.deepEqual(consoleErrors, [], 'no script error on the page');
  assert.deepEqual(contacted, [], 'no host outside the local server was reached (the mocked API answered from the fixture)');
  const narrowed = ['VEIL_GALLERY_ONLY', 'VEIL_GALLERY_FILES', 'VEIL_GALLERY_THEMES'].some((k) => process.env[k]);
  assert.equal(shots.length, narrowed ? shots.length : 48);
  assert.deepEqual(shots.filter((s) => !s.ok).map((s) => `${s.file}: ${Object.entries(s.pass).filter(([, v]) => !v).map(([k]) => k)}`), [], 'every measure passes on every shot');
});
