import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import uiText from '../../../../contracts/ui_text.json';
import examples from '../../../../contracts/report_examples.json';
import { rowsText } from '../../analytics/text';
import type { Insights, World } from '../../analytics/types';
import type { Refs } from '../../contracts/ui';
import { loadInsights } from '../../data/files';
import { EMPTY_SYNC, type GraphDriver } from '../../genui';
import { tokenizeCypher } from '../../genui/cypher';
import { kindNamesOf } from '../../graph/kindName';
import type { GraphIndex } from '../../graph/logic';
import type { RelateEngine } from '../engine';
import { ranByLine } from '../strings';
import { MAX_DEPTH } from '../walk';
import { findableNodes, matchAnyone } from '../wholeGraph';
import { fold } from '../search';
import { noteOf, offeredSorts, orderCompanies, shippedSorts, useFacts, waitingFor, type SortId } from './browse';
import { sectionsFor } from './sections';
import { runReport, type Evidence, type ReportSection, type ReportSubject } from './run';
import { nameOf, rowText } from './shape';
import { searchRows, subjectKind, type SubjectKind } from './subject';
import './report.css';

// The Examples menu names the five kinds of report. What a node IS is kindName.ts's, on the header and in the search; these name only the report to open.
const reportNames: Record<SubjectKind, string> = { company: 'Company', person: 'Person', holding: 'Holding', officer: 'Officer', agent: 'Formation agent' };
const emptyRefs: Refs = { nodes: [], edges: [] };
/** OWNER-1026: how long a section stays lit after a "Jump to section" pick (report.css fades it over the same time). */
const FLASH_MS = 1000;
const foldName = (s: string) => fold(s).replace(/\blimited\b/g, 'ltd');
const stamps = (runs: Evidence[]) => runs.map(run => run.text).filter(Boolean).join('\n\n');

function SubjectField({ index, onPick, companiesOnly = false, label, placeholder, onRoom }: {
  index: GraphIndex; onPick: (id: string) => void; companiesOnly?: boolean; label: string; placeholder: string;
  onRoom?: (() => void) | undefined;
}) {
  const uid = useId();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const candidates = useMemo(() => findableNodes(index).filter(f => !companiesOnly || f.node.label === 'Company')
    .map(f => ({ ...f, name: foldName(f.name) })), [index, companiesOnly]);
  const hits = open ? matchAnyone(candidates, foldName(q)).slice(0, 8) : [];
  const rows = searchRows(hits, kindNamesOf(index));
  const pick = (id: string) => {
    onPick(id);
    setQ(companiesOnly ? nameOf(index, id) : '');
    setOpen(false);
  };
  return (
    <form class="report-picker" onSubmit={event => { event.preventDefault(); if (hits[0]) pick(hits[0].id); }}>
      <label for={uid} class="report-field-label">{label}</label>
      <input id={uid} type="search" value={q} placeholder={placeholder} autocomplete="off"
        onInput={event => { setQ(event.currentTarget.value); setOpen(true); }}
        onFocus={() => { setOpen(true); onRoom?.(); }}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } }} />
      {open && q.trim() ? (
        <ul class="report-options" aria-label="Matching subjects">
          {rows.length ? rows.map(row =>
            <li key={row.id}><button type="button" onClick={() => pick(row.id)}>{row.text} <small>{row.detail ? `${row.kind} · ${row.detail}` : row.kind}</small></button></li>
          ) : <li>No matching subjects.</li>}
        </ul>
      ) : null}
    </form>
  );
}

/** OWNER-1020: the rows a page holds are what the pane's height holds. Eight until the list is measured (and where nothing can be: a page with no layout). */
const FALLBACK_ROWS = 8;
const MIN_ROWS = 1;

/** How many rows of the list's fixed height (its `li` min-height, report.css) and gap fit in its height. Null while there is nothing to measure. */
export function rowsThatFit(list: HTMLElement): number | null {
  const row = list.firstElementChild;
  if (!row || typeof getComputedStyle !== 'function' || !list.clientHeight) return null;
  const rowHeight = parseFloat(getComputedStyle(row).minHeight);
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
  if (!(rowHeight > 0)) return null;
  return Math.max(MIN_ROWS, Math.floor((list.clientHeight + gap) / (rowHeight + gap)));
}

function CompanyBrowser({ index, onPick, engine, active, shipped }: { index: GraphIndex; onPick: (id: string) => void; engine: RelateEngine | null; active: boolean; shipped?: readonly SortId[] | undefined }) {
  const [order, setOrder] = useState<SortId>('name');
  const [first, setFirst] = useState(0); // the index of the first row shown: a resize keeps this company first, Previous and Next move by one page
  const [rows, setRows] = useState(FALLBACK_ROWS);
  const list = useRef<HTMLUListElement>(null);
  // OWNER-1024: the sorts are the ones the loaded file holds data for (Relate reads them, browse.ts); the sort picked is kept only while the file offers it.
  // OWNER-1064: a file this build ships has its sorts in the select at once (`shipped`); a pick whose read has not landed keeps the name order and says so, quietly.
  const facts = useFacts(engine, active);
  const everyone = useMemo(() => [...index.nodes.values()].filter(node => node.label === 'Company'), [index]);
  const sorts = useMemo(() => offeredSorts(everyone, facts, shipped), [everyone, facts, shipped]);
  const sort = sorts.find(option => option.id === order) ?? sorts[0]!;
  const waiting = waitingFor(sort, facts);
  const companies = useMemo(() => orderCompanies(everyone, facts, waiting ? sorts[0]! : sort), [everyone, facts, sort, waiting]);
  // the list fills the pane (report.css): its height is the pane's, and the page size is what that height holds, again at every resize of the pane
  const hasList = companies.length > 0;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const fit = () => { const n = rowsThatFit(el); if (n !== null) setRows(n); };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [hasList]);
  const from = first;
  const to = Math.min(from + rows, companies.length);
  return (
    <section class="report-companies" aria-label="Browse companies">
      <h3>Browse companies</h3>
      {companies.length ? <>
        <label class="report-companies-sort">Sort by <select value={sort.id} onChange={event => {
          setOrder(event.currentTarget.value as SortId);
          setFirst(0);
        }}>
          {sorts.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select></label>
        <ul class="report-companies-list" ref={list} style={`--report-rows: ${rows}`}>
          {companies.slice(from, to).map(company => {
            const note = waiting ? null : noteOf(sort, company, facts);
            return <li key={company.id}>
              <button type="button" title={company.text} onClick={() => onPick(company.id)}>
                <span>{company.text}</span>{note ? <small>{note}</small> : null}
              </button>
            </li>;
          })}
        </ul>
        <div class="report-companies-pager">
          <p role="status">{from + 1}–{to} of {companies.length.toLocaleString('en')} companies{waiting ? ' · Sorting…' : ''}</p>
          <button type="button" disabled={from === 0} onClick={() => setFirst(Math.max(0, from - rows))}>Previous</button>
          <button type="button" disabled={to === companies.length} onClick={() => setFirst(from + rows)}>Next</button>
        </div>
      </> : <p>No companies in this file.</p>}
    </section>
  );
}

/**
 * TRACE-LIFE-948 (owner: "to choose we have to scroll ... It could be better as a pop-up"): a row of choices is one button that opens them all
 * as a menu over the report, never a strip that scrolls sideways. A pick, Escape or a press outside closes it.
 */
function ChoiceMenu({ name, label, onRoom, children }: {
  name: string; label: string; onRoom?: (() => void) | undefined; children: (close: () => void) => ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || typeof document.addEventListener !== 'function') return;
    const away = (event: Event) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => { setOpen(false); };
  return (
    <div class="report-menu" ref={wrap} onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation(); // the menu's Escape, not the graph's
      setOpen(false);
      trigger.current?.focus?.();
    }}>
      <button type="button" ref={trigger} data-report-menu={name} aria-expanded={open} onClick={() => { if (!open) onRoom?.(); setOpen(!open); }}>
        {label}<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      {open ? <div class="report-menu-list" data-report-menu-list={name}>{children(close)}</div> : null}
    </div>
  );
}

function EvidenceFold({ section }: { section: ReportSection }) {
  const [copy, setCopy] = useState('');
  if (!section.runs.length && !section.pageJoin) return null;
  const origin = (run: Evidence) => run.origin === 'recorded'
    ? `Recorded when this snapshot was built · ${run.ms} ms`
    : ranByLine(run.origin, run.ms) ?? 'Worked out in this page';
  return (
    <details class="report-evidence">
      <summary>Cypher · {section.runs.length === 1
        ? [section.runs[0]!.rows === null ? '' : rowsText(section.runs[0]!.rows), origin(section.runs[0]!)].filter(Boolean).join(' · ')
        : section.runs.length ? `${section.runs.length} sources` : 'Page calculation'}</summary>
      {section.pageJoin ? <p>{section.pageJoin}</p> : null}
      {section.runs.map(run => (
        <div key={run.name}>
          {section.runs.length > 1 ? <p>{run.name} · {run.rows === null ? '' : `${rowsText(run.rows)} · `}{origin(run)}</p> : null}
          <pre><code>{tokenizeCypher(run.text).map((part, i) => part.kind === 'text' ? part.text : <span key={i} class={`ror-cy-${part.kind}`}>{part.text}</span>)}</code></pre>
          {Object.keys(run.params).length ? <pre>{JSON.stringify(run.params, null, 2)}</pre> : null}
        </div>
      ))}
      {section.runs.length ? <button type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(stamps(section.runs));
          setCopy('Copied');
        } catch {
          setCopy('Copy unavailable');
        }
      }}>{copy || 'Copy Cypher'}</button> : null}
    </details>
  );
}

export interface ReportProps {
  index: GraphIndex;
  world?: World | undefined;
  engine: RelateEngine | null;
  subjectId?: string | null | undefined;
  onPick?: ((id: string) => void) | undefined;
  graph?: GraphDriver | null;
  active?: boolean;
  clearSignal?: number;
  start?: (() => void) | undefined;
  /** The reader asked to see a section on the graph (hover, focus or pin). The phone sheet answers by bringing the graph into view; the standing highlight never asks. */
  onShow?: (() => void) | undefined;
  /** A menu or the search opened: the phone sheet answers by growing to full, so every choice shows without a scroll (TRACE-LIFE-948). */
  onRoom?: (() => void) | undefined;
  /** The report is about the demo's invented world, and says so (the tag and the foot line). False for a visitor's own file, which is not invented. Default true. */
  fictional?: boolean;
  /** BACK-951: Back, beside the title, takes the reader one step back to the view he had (Explore keeps the steps). Absent: no Back. */
  onBack?: (() => void) | undefined;
  /** BACK-951: a step lies behind. False: Back is shown, disabled. */
  canBack?: boolean;
  /** BACK-951: the section kept on the graph when the report opens (Back returns it), and every change of it, for the page to keep. */
  pin?: string | null | undefined;
  onPin?: ((section: string | null) => void) | undefined;
  /** OWNER-1064: the manifest sha of the file the report is about. A file this build ships has its Browse sorts known before Relate has read it (browse.ts shippedSorts). */
  storeSha?: string | null | undefined;
}

export function Report({ index, world, engine, subjectId, onPick, graph, active = true, clearSignal = 0, start, onShow, onRoom, fictional = true, onBack, canBack = false, pin, onPin, storeSha }: ReportProps) {
  const id = subjectId ?? ''; // OWNER-1020: no subject is the start state (the search, a hint, Browse companies), in the demo and on a visitor's file alike
  const kind = subjectKind(index, id, world?.facts.persons[id]?.not_ranked === 1);
  const node = kind ? index.nodes.get(id) : undefined;
  const starting = !node && !!onPick; // the start state: no subject the data holds
  const [insights, setInsights] = useState<Insights>();
  const [depth, setDepth] = useState(MAX_DEPTH);
  const [path, setPath] = useState<string>();
  const [sections, setSections] = useState<{ run: object; results: Record<string, ReportSection> }>();
  const [hover, setHover] = useState<string>();
  const [pinned, setPinned] = useState<string | undefined>(pin ?? undefined);
  const [flash, setFlash] = useState<{ id: string; again: boolean }>(); // OWNER-1026: the section a jump landed on, lit for FLASH_MS; `again` flips on every pick so the fade restarts
  const flashEnds = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(flashEnds.current), []);
  const positions = useRef(new Map<string, HTMLElement>());
  const headings = useRef(new Map<string, HTMLElement>());
  const head = useRef<HTMLElement>(null);
  const uid = useId();
  useEffect(() => {
    if (!world) return;
    let current = true;
    void loadInsights('demo').then(value => {
      if (current && value.dataset.manifest_sha256 === world.dataset.manifest_sha256) setInsights(value);
    }, () => {});
    return () => { current = false; };
  }, [world]);
  const subject: ReportSubject | null = kind ? { id, kind } : null;
  const run = useMemo(() => ({}), [engine, index, id, kind, depth, path, world, insights, active]);
  useEffect(() => {
    if (!engine || !subject || !active) return;
    const abort = new AbortController();
    void runReport(engine, index, subject, { depth, path, world, insights, signal: abort.signal, onSection: section => {
      setSections(previous => ({ run, results: { ...(previous?.run === run ? previous.results : {}), [section.id]: section } }));
    } });
    return () => abort.abort();
  }, [run]);
  const cleared = useRef({ id, clearSignal });
  useEffect(() => {
    if (cleared.current.id === id && cleared.current.clearSignal === clearSignal) return; // not at mount: a report opened by Back keeps its section
    cleared.current = { id, clearSignal };
    setPinned(undefined);
    setHover(undefined);
  }, [id, clearSignal]);
  useEffect(() => { onPin?.(pinned ?? null); }, [pinned]);

  const specs = kind ? sectionsFor(kind, node?.label === 'Person') : [];
  const current = sections?.run === run ? sections.results : {};
  const runs = [...new Set(Object.values(current).flatMap(section => section.runs))].filter(evidence => evidence.origin === 'relate_tab');
  const count = runs.reduce((n, evidence) => n + evidence.statements, 0);
  const ms = runs.reduce((n, evidence) => n + (evidence.ms ?? 0), 0);
  const chosen = hover ?? pinned;
  const standing = [current.C2?.lit, current.C4?.lit];
  const lit = chosen ? current[chosen]?.lit ?? emptyRefs : {
    nodes: [...new Set(standing.flatMap(refs => refs?.nodes ?? []))],
    edges: [...new Set(standing.flatMap(refs => refs?.edges ?? []))],
  };
  const litNodes = [...new Set([id, ...lit.nodes])];
  const litKey = JSON.stringify([litNodes, lit.edges]);
  // OWNER-983 (owner ruling #995): the pointer or keyboard focus on a line, and leaving it, only light what the picture holds: no node added, no camera
  // move (Sync.lightOnly). The opening highlight and a section kept with no hover or focus on it (a tap) are full applies, as before.
  const hoverSeen = useRef<string | undefined>(undefined);
  useEffect(() => {
    const light = hover !== undefined || hoverSeen.current !== undefined;
    if (active && node) graph?.apply({ focus: id, glow: [], highlight: { nodes: litNodes, edges: lit.edges }, ...(light ? { lightOnly: true as const } : {}) });
  }, [graph, id, node, litKey, active]);
  useEffect(() => { hoverSeen.current = hover; }, [hover]);
  // leaving the report (another mode) takes its highlight off the graph
  const leaving = useRef({ graph, active });
  leaving.current = { graph, active };
  useEffect(() => () => { if (leaving.current.active) leaving.current.graph?.apply(EMPTY_SYNC); }, []);
  const settled = specs.every(spec => spec.id in current);
  const personEmpty = kind === 'person' ? specs.filter(spec => current[spec.id]?.status === 'empty') : [];

  return (
    <article class="report report-explore" data-report="" data-subject={node ? id : ''} data-kind={kind ?? ''} data-settled={settled ? 'true' : 'false'} {...(starting ? { 'data-start': '' } : {})}>
      <header class="report-head" ref={head}>
        <div class="report-heading">
          {onBack ? <button type="button" class="report-back" data-report-back="" aria-label="Back to the previous view" aria-disabled={canBack ? 'false' : 'true'}
            onClick={() => { if (canBack) onBack(); }}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M7.5 2.5L4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>Back
          </button> : null}
          <h2>{node?.text ?? 'Ownership report'}</h2>
          <span class="report-label">{kind ? kindNamesOf(index).get(id)?.text ?? '' : ''}{kind === 'agent' ? <> <span data-report-note="">Formation agent</span></> : null}{fictional ? <> <span data-data-label="tag">{uiText.data_label.tag}</span></> : null}</span>
        </div>
        {onPick ? <SubjectField index={index} onPick={onPick} label="Find a company, person or holding"
          placeholder="Name or company number, e.g. Zorvex" onRoom={onRoom} /> : null}
        {(onPick && fictional) || specs.length ? <div class="report-menus">
          {onPick && fictional ? <ChoiceMenu name="examples" label="Examples" onRoom={onRoom}>{close =>
            <div role="group" aria-label="Fictional examples">
              {Object.entries(examples).filter(([, subject]) => index.nodes.has(subject)).map(([example, subject]) =>
                <button type="button" key={example} data-report-example={example} aria-pressed={id === subject} onClick={() => { close(); onPick(subject); }}>
                  {reportNames[example as SubjectKind]} <small>{index.nodes.get(subject)?.text}</small></button>)}
            </div>}</ChoiceMenu> : null}
          {specs.length ? <ChoiceMenu name="sections" label="Jump to section" onRoom={onRoom}>{close =>
            <nav aria-label="Report sections">
              {specs.filter(spec => !personEmpty.includes(spec)).map(spec => <button type="button" key={spec.id} onClick={() => {
                close();
                const target = positions.current.get(spec.id);
                // just under the sticky head as it is now: it wraps to more lines in a narrow pane than the 12rem the sheet assumes, and would hide the heading
                target?.style.setProperty('scroll-margin-top', `${head.current?.getBoundingClientRect().height ?? 0}px`);
                target?.scrollIntoView({ block: 'start' });
                headings.current.get(spec.id)?.focus({ preventScroll: true });
                clearTimeout(flashEnds.current);
                setFlash(previous => ({ id: spec.id, again: !!previous && !previous.again }));
                flashEnds.current = setTimeout(() => setFlash(undefined), FLASH_MS);
              }}>{current[spec.id]?.title ?? spec.title}</button>)}
            </nav>}</ChoiceMenu> : null}
        </div> : null}
        {count ? <p class="report-run" data-report-live={count} data-read-mode={runs[0]?.mode}>Relate ran {count} {count === 1 ? 'query' : 'queries'} in your browser tab · {ms < 1 ? '<1' : ms.toFixed(1)} ms total</p> : null}
        {start ? <button type="button" onClick={start}>Start Relate in this tab</button> : null}
      </header>
      <div class="report-sections">
        {node ? <p class="report-hint" data-report-hint="">
          <span class="report-hint-hover">Hover a line to see it on the graph. Click Show on graph to keep it.</span>
          <span class="report-hint-touch">Tap Show on graph to see a section on the graph and keep it.</span>
        </p> : null}
        {starting ? <p class="report-hint" data-report-hint="start">
          <span class="report-hint-hover">Search, pick a company below, or click a node in the graph.</span>
          <span class="report-hint-touch">Search, pick a company below, or tap a node in the graph.</span>
        </p> : null}
        {!node && id ? <p>This subject is unavailable in this data.</p> : null}
        {starting ? <CompanyBrowser index={index} onPick={onPick} engine={engine} active={active} shipped={start ? undefined : shippedSorts(storeSha)} /> : null}
        {specs.filter(spec => !personEmpty.includes(spec)).map(spec => {
          const section = current[spec.id];
          const cap = spec.id === 'C10' || spec.id === 'A1' ? 20 : 5;
          const hasLight = !!(section?.lit.nodes.length || section?.lit.edges.length);
          return (
            <section key={spec.id} data-report-section={spec.id} data-status={section?.status ?? 'waiting'} data-lit={hasLight ? (pinned === spec.id ? 'pinned' : 'yes') : undefined}
              aria-labelledby={`${uid}-${spec.id}`} tabIndex={-1} {...(flash?.id === spec.id ? { class: 'report-flash', 'data-flash': flash.again ? 'again' : '' } : {})}
              ref={el => { if (el) positions.current.set(spec.id, el); else positions.current.delete(spec.id); }}
              onMouseEnter={() => { if (hasLight) { onShow?.(); setHover(spec.id); } }}
              onMouseLeave={() => setHover(undefined)}>
              <h3 id={`${uid}-${spec.id}`} tabIndex={-1} ref={el => { if (el) headings.current.set(spec.id, el); else headings.current.delete(spec.id); }}>{section?.title ?? spec.title}</h3>
              {spec.id === 'C4' ? <label class="report-depth">Layers <select value={depth} onChange={e => setDepth(Number(e.currentTarget.value))}>
                {Array.from({ length: MAX_DEPTH }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </select></label> : null}
              {spec.id === 'C11' ? <SubjectField key={id} index={index} onPick={setPath} companiesOnly label="Find another company" placeholder="Name or company number" /> : null}
              <p>{section?.answer || (!section ? 'Waiting for this section…' : section.rows.length > 1 ? `${section.rows.length} results` : '')}</p>
              {section?.rows.length ? <ul class="report-rows">{section.rows.slice(0, cap).map((row, i) => (
                <li key={i}>{rowText(index, row, spec.id)}
                  {typeof row.count === 'number' && typeof row.total === 'number' ? <><meter min={0} max={row.total} value={row.count} aria-label={String(row.answer)} /> <span>{row.count} of {row.total}</span></> : null}</li>
              ))}</ul> : null}
              {section && section.rows.length > cap ? <p>Showing {cap} of {section.rows.length}{hasLight ? ` · Show on graph lights all ${section.rows.length}` : ''}.</p> : null}
              {hasLight ? <button type="button" class="report-pin" aria-pressed={pinned === spec.id} onFocus={() => { onShow?.(); setHover(spec.id); }} onBlur={() => setHover(undefined)}
                onClick={() => { if (pinned !== spec.id) onShow?.(); setPinned(value => value === spec.id ? undefined : spec.id); }}>Show on graph</button> : null}
              {section ? <EvidenceFold section={section} /> : null}
            </section>
          );
        })}
        {personEmpty.length ? <p>Not in this data for this person · {personEmpty.map(spec => spec.title).join(', ')}.</p> : null}
        {fictional && !starting ? <p class="report-foot">{uiText.data_label.short}</p> : null}
      </div>
    </article>
  );
}
