// Explore: the graph and the chat side by side, in a grid, so a panel never covers part of the graph (the known weakness of the B sheet).
// A slim bar above both holds the tabs and the Save case group (left) and the chat icon button (right); under it the graph stage and the chat panel share
// their top and bottom edges. The chat collapses with the button; collapsed, the graph takes the whole width. The graph's size control and
// the company card in the chat's answers are parts the other tasks built; this page mounts them and wires the three seams:
//   graph -> page: onSelect, onView (the view is the chat's GraphDriver), page -> graph: the standing highlight is the chat hub's.
// Two ways to explore share that frame: "With AI" (the chat) and Trace (the ownership report). OWNER-963 (owner #963): Trace's question form is gone, so Trace is the report
// alone. Both panels stay mounted; the tabs only change which one shows. The graph is mounted once, so its camera, size step and pinned card never reset,
// and each mode lights the graph only while it is the open one (modeDriver.ts).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { hrefFor, normalisePath, queryOf } from '../../app/router';
import { useWorld } from '../../analytics/world';
import { indexGraph } from '../../graph/logic';
import { Report } from '../../relate/report/Report';
import { subjectKind } from '../../relate/report/subject';
import { useBackend } from '../../app/context';
import { TARGET } from '../../app/target';
import { DEMO_EXAMPLES, demoExamplesFor } from '../../backend/fixture';
import { useByod, useDataBackend } from '../../byod/loaded';
import { BYOD } from '../../byod/strings';
import { dataFacts } from '../../byod/dataFacts';
import { FileControl, OpenData } from '../../byod/OpenData';
import type { GraphData } from '../../backend/types';
import { ALLOWANCE_FIXTURE, ChatPanel, type RecognitionCtor } from '../../chat';
import { RELATE_TAB_WIRED, autoStartsHere, tabRuntime, useRelateAutoStart, useRelateTab, type TabState } from '../../core/relate';
import { GraphPanel } from '../../graph/GraphPanel';
import { DecoNodes } from '../../deco-nodes';
import { usePhoneQuery } from '../../graph/phone';
import type { GraphView } from '../../graph/types';
import { CaseStore, caseBridge } from '../../savecase/bridge';
import { caseSubject, subjectOfT } from '../../savecase/schema';
import { SaveCase, caseInAddress, storeNow } from '../../savecase/SaveCase';
import { UnsavedBar } from '../../savecase/UnsavedBar';
import { useUnsaved } from '../../savecase/useUnsaved';
import { engineFor, sameStore } from '../../relate/engine';
import { isRealStore, useHealthState } from '../shared/demo';
import { L } from '../shared/layoutStrings';
import { P } from '../shared/strings';
import { firstMode, useAskRoute, type AskRoute } from './askRoute';
import { ModeTabs } from './ModeTabs';
import { createModeDriver } from './modeDriver';
import { agentRanBy, modeHead, tabHead, traceRuns } from './modeHead';
import { aiLive, modeHref, parseMode, type ExploreMode } from './modes';
import { runDemoExample } from './runExample';
import { isLiveExample, runLiveExample, withLiveExamples } from './liveExamples';
import { PanelEdge } from './PanelEdge';
import { RECORDED_INDEX, isRecordedExample, recordedSummary, runRecordedExample } from './recordedExamples';
import { DEMO_EXAMPLE, DEMO_OWNERS } from './demoExample';
import { summaryOf } from '../../agent/summary';
import { createPageEngine } from '../../relate/pageEngine';
import { BottomSheet, SHEET_ID } from './sheet/BottomSheet';
import { SheetOpener } from './sheet/SheetOpener';
import { wrapForSheet } from './sheet/sheetDriver';
import { coverFor, heightOf, type Snap } from './sheet/sheetMath';
import { useSheet, type Sheet } from './sheet/useSheet';
import { useStoreCounts } from './useStoreCounts';
import { createBackSteps } from './traceBack';
import { phaseForGraph, useExploreGraph, useGraphSource } from './useGraphSource';
import './explore.css';
import './sheet/sheet.css';

const OFF: TabState = { s: 'off' };
const IDS = {
  ai: { tab: 'explore-tab-ai', panel: 'explore-panel-ai' },
  relate: { tab: 'explore-tab-relate', panel: 'explore-panel-relate' },
} as const;

export interface ExploreProps {
  /** A question handed over from the Landing (#/explore?ask=...). Asked once, where askRoute.ts says: the chat, or Without AI's Owners. */
  ask?: string;
  /** The speech engine. Undefined: the browser's own. Null: none. Tests pass a fake. */
  speech?: RecognitionCtor | null;
  /** The address's ?mode= value. "relate" opens Trace; anything else opens the chat. A question handed over opens where askRoute.ts says. */
  mode?: string | null;
  subject?: string | null;
  /** The address's ?store= value: the store the subject was picked on (caseStore). Absent: the demo. */
  subjectStore?: string | null;
}

export function Explore({ ask: askProp, speech, mode: modeParam, subject: subjectParam, subjectStore }: ExploreProps) {
  // The question handed over is read once, at mount (FX0f, review2 SHOULD-1). On a fresh load of #/explore?ask=... the address is rewritten
  // below, then the router re-reads it and renders this page again with no ask; a company question still waits for the graph by then.
  const [handed] = useState(() => askProp);
  const backend = useDataBackend(useBackend());   // 17c: the file's own backend while a file is open
  const loaded = useByod().loaded;
  const fileName = loaded?.name;
  const fileOpen = fileName !== undefined;
  // Which store this page reads: the open file's own bytes, or the demo. A question, its answer and a lit chain belong to one store, so a swap starts them over (R3-FIX-1203).
  const source = loaded?.descriptor.pack.raw_sha256 ?? 'demo';
  const sourceRef = useRef(source);
  sourceRef.current = source;
  // The report's subject is kept with the store it was picked on: after a swap the report does not open a record of the new store that only shares the id (Codex P2,
  // R3-FIX5-1203). An address subject names its store, and is taken only on that store, at mount and when browser history changes the entry (R3-FIX7-1203).
  const addressSubject = () => ((subjectStore ?? storeNow('demo')) === storeNow(sourceRef.current) ? subjectParam : null);
  const [subjectAt, setSubjectAt] = useState(() => ({ source, id: addressSubject() }));
  const subject = subjectAt.source === source ? subjectAt.id : null;
  // BACK-951 (owner #951): every change of the subject while the report is on screen is one Back step, whoever made it (a click on the graph, a pick,
  // a case, the address): the step keeps the view the reader had, and Back (goBack, below) puts it back. `now` is what he sees: the subject and
  // whether the report is open (written in the render), the pinned card and the section kept on the graph (told by the graph and the report).
  const steps = useRef(createBackSteps()).current;
  const [canBack, setCanBack] = useState(false);
  const now = useRef({ subject: null as string | null, report: false, pin: null as string | null, section: null as string | null });
  // What Back hands back, once: the card to pin (bound to the store) and the section the report it opens keeps on the graph
  const [pinTo, setPinTo] = useState<{ source: string; id: string | null } | null>(null);
  const [sectionTo, setSectionTo] = useState<string | null>(null);
  const setSubject = (id: string | null | undefined, step = true): void => {
    const v = viewRef.current;
    if (step && (id ?? null) !== now.current.subject) {
      setSectionTo(null);
      if (now.current.report && v) {
        steps.push({ subject: now.current.subject, focus: v.counts().focus ?? null, step: v.getSize(), framing: v.cameraHold?.() ?? null, pin: now.current.pin, section: now.current.section });
        setCanBack(true);
      }
    }
    setSubjectAt({ source: sourceRef.current, id });
  };
  useEffect(() => {
    // An address that holds a case does not own the subject: the case does (below), and its address carries none, so reading it here would put a case's report on the default company (TRACE-LIFE-948 round 2 P1-1).
    if (caseInAddress()) return;
    setSubject(addressSubject());
  }, [subjectParam, subjectStore]);
  // A case opened for the report puts it on the case's subject (`t`), or on the start state (no subject) when it has none, on every open. The address cannot say so: picking a
  // subject rewrites it with no hashchange, so reopening the case can leave the address as it was while the report shows another subject (TRACE-LIFE-948 review P1-1, round 2 P2-1).
  useEffect(() => {
    const take = () => {
      const ask = caseBridge.pendingSubject(storeNow(sourceRef.current));
      if (ask === null) return;
      caseBridge.acceptSubject();
      setSubject(ask.t === null ? null : subjectOfT(ask.t));
    };
    take(); // a case in the address at load is requested by the Save case button, which mounted (and ran its effect) before this one
    return caseBridge.subscribe(take);
  }, []);
  const firstSourceValue = useRef(source);
  const { health, settled } = useHealthState(backend);
  // The graph, or its failure, is kept with the store it was read from: after a swap the page draws nothing until the new store's own graph is in (a failed Back to the demo
  // must not leave the file's graph under the demo's labels, R3-FIX3-1203).
  const [read, setRead] = useState<{ source: string; data: GraphData | null; failed: boolean } | null>(null);
  const data = read?.source === source ? read.data : null;
  const graphFailed = read?.source === source && read.failed;
  const [view, setView] = useState<GraphView | null>(null);
  const [open, setOpen] = useState(true);
  const [cleared, setCleared] = useState(0);
  const [relateCleared, setRelateCleared] = useState(0);
  // a store swap forgets the chat's answer and the report's lit chain too: they were drawn on the previous store's graph
  const firstSource = useRef(true);
  useEffect(() => {
    if (firstSource.current) { firstSource.current = false; return; }
    setCleared((n) => n + 1);
    setRelateCleared((n) => n + 1);
    steps.clear(); // the steps were views of the other store
    setCanBack(false);
  }, [source]);
  const [chosen, setMode] = useState<ExploreMode>(() => (handed ? firstMode(handed) : parseMode(modeParam)));
  const [switched, setSwitched] = useState(false);
  // FX0-T3 review MUST-1: a graph that failed to load (graphFailed, above) is a known fact for the route (it opens With AI), so the neutral state always ends
  // FX0d: where the handed-over question opens (askRoute.ts). The chat gets it only once it is known to open With AI, and (STEP3 S4) only
  // once the door's Health has settled: before, the chat read it at mount while Health was still null, took that for "no AI" and answered a
  // live door's question with the worked-examples notice. On the fixture door Health settles within the same frames as before.
  const { route, waitsForGraph } = useAskRoute(handed, backend, data, graphFailed);
  // The handed question was meant for the store the page opened on. A store swap remounts the chat (key={source} below), and the new chat must not ask it again of the new store.
  const swapped = useRef(false);
  if (source !== firstSourceValue.current) swapped.current = true;
  const ask = route?.mode === 'ai' && settled && !swapped.current ? handed : undefined;
  // FX0-T3 review SHOULD-1: a tab picked while the route is not decided wins. It ends the routing, and the route never overrides it.
  const [picked, setPicked] = useState(false);
  // FX0-T3 (review2 Orbit call 2): a company question waits for facts before it is routed. Until then the page has NO mode: both panels
  // hidden, main busy and without data-mode, no tab selected, neutral words on the phone opener and sheet. It never shows the mode it might
  // not open in (before, Without AI showed first and then jumped to With AI for a company the page does not hold).
  const routing = !!handed?.trim() && route === null && !picked;
  // In the render the route lands in, the page shows the route's mode at once (the layout effect below then keeps it in `chosen`). Reading
  // `chosen` there would show firstMode for one commit: an off-list question went null -> Without AI -> With AI and played the switch
  // animation (review SHOULD-3, M13).
  const applied = useRef<AskRoute | null>(null);
  const mode: ExploreMode | null = routing ? null : route && !picked && applied.current !== route ? route.mode : chosen;
  const reportOpen = mode === 'relate';
  now.current.subject = subject ?? null;
  now.current.report = reportOpen;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const title = useRef<HTMLHeadingElement>(null);
  // The ?mode= value this page last wrote into the address itself (null: none, plain #/explore). FX0-T5: on a fresh load the router re-reads
  // the address the mount effect wrote and hands it back as `modeParam`; that echo is the page's own write, not a link, so it must not move
  // the mode (on a phone the route's own write waits for the sheet, so the echo would take a worked example back to Without AI).
  const wrote = useRef<string | null | undefined>(undefined);
  const writeAddress = (m: ExploreMode) => {
    if (typeof window === 'undefined') return;
    wrote.current = m === 'relate' ? 'relate' : null;
    window.history?.replaceState(null, '', modeHref(m, subject, storeNow(source)));
  };

  // A question handed over from the Landing: it is asked once, so the address drops it (back and reload stay on plain #/explore and
  // never ask again; on a live door a second ask would spend allowance), and focus moves to the page's heading so the Landing -> Explore
  // focus order does not fall to the top of the document.
  useEffect(() => {
    if (!handed) return;
    writeAddress(modeRef.current ?? firstMode(handed)); // still routing: the address it would have opened in, as before FX0-T3
    title.current?.focus();
  }, []);

  // The phone: the chat is a bottom sheet (sheet/), opened from a button over the graph. Wide screens keep the side column and its toggle.
  const phone = usePhoneQuery();
  const mainRef = useRef<HTMLElement>(null);
  const graphRef = useRef<HTMLElement>(null);
  // The head floats over the stage, so the graph's list (which fills the stage) starts under it: the list's first rows are neither printed over nor covered by the
  // proof lines. The head's height is its content's (the lines wrap), so it is read here and handed to explore.css as --explore-head.
  const headRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const head = headRef.current;
    const stage = head?.parentElement;
    if (!head || !stage) return;
    const set = () => stage.style.setProperty('--explore-head', `${head.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return () => stage.style.removeProperty('--explore-head');
    const watch = new ResizeObserver(set);
    watch.observe(head);
    return () => { watch.disconnect(); stage.style.removeProperty('--explore-head'); };
  }, [phone]);
  const openerRef = useRef<HTMLButtonElement>(null);
  const sheetTitle = useRef<HTMLHeadingElement>(null);
  const sheetRoot = useRef<HTMLElement>(null);
  const viewRef = useRef<GraphView | null>(null);
  viewRef.current = view;
  const sheetRef = useRef<Sheet | null>(null);
  const coverSet = useRef(false);
  const pendingMode = useRef<ExploreMode | null>(null);
  const pendingCaseHash = useRef<string | null>(null);
  /** The camera keeps the picture clear of the sheet: the TARGET height of the snap it is going to (not the animated one; half's for full), then one fit. */
  const coverTo = (snap: Snap) => {
    const v = viewRef.current;
    const sh = sheetRef.current;
    if (!v || !sh || sh.vp.kb > 0) return; // with the keyboard up the sheet never snaps for the camera
    let cover = 0;
    const stage = graphRef.current?.querySelector?.('.graph-stage') as HTMLElement | null | undefined;
    if (snap !== 'closed' && stage && typeof window !== 'undefined') {
      const box = stage.getBoundingClientRect();
      // full is taller than the stage (the sheet reaches 48 px from the top), so its cover would leave the picture no room and shrink it to a speck:
      // at full the camera keeps half's cover, and the picture simply sits behind the taller sheet
      cover = coverFor(box.top + box.height, window.innerHeight, heightOf(snap === 'full' ? 'half' : snap, sh.heights));
    }
    coverSet.current = cover > 0;
    v.setCover?.(cover);
    v.fit?.();
  };
  const inertTargets = () => {
    const out: HTMLElement[] = [];
    const main = mainRef.current;
    for (const el of Array.from(main?.parentElement?.children ?? [])) if (el !== (main as unknown as Element)) out.push(el as HTMLElement);
    if (graphRef.current) out.push(graphRef.current);
    return out;
  };
  const sheet = useSheet({
    phone, initial: phone && handed ? 'half' : 'closed', openerRef, titleRef: sheetTitle, rootRef: sheetRoot, inertTargets, onSnap: coverTo, onSettled: () => writeHeld(),
    deferEntry: mode === null,
    ...(reportOpen ? { halfShare: 0.6, scrollSelector: '.report-explore' } : {}),
  });
  sheetRef.current = sheet;
  // the camera meets the sheet where it already is: a question handed over opens it at half before the graph exists, and a window that
  // stops being a phone gives the cover back
  useEffect(() => {
    if (phone && sheet.snap !== 'closed') coverTo(sheet.snap);
  }, [view, sheet.heights.half]);
  useEffect(() => {
    if (phone || !coverSet.current) return;
    coverSet.current = false;
    viewRef.current?.setCover?.(0);
  }, [phone]);

  // The address can change under the page: a link to ?mode=relate (the shell passes the new value), or a hashchange whose value equals the
  // one the page already holds, because the switch writes the address with replaceState and the shell never sees that write.
  const firstParam = useRef(true);
  useEffect(() => {
    if (firstParam.current) { firstParam.current = false; return; }
    if (wrote.current !== undefined && (modeParam ?? null) === wrote.current) return; // the page's own write, read back by the router
    setMode(parseMode(modeParam));
  }, [modeParam]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onHash = () => {
      const hash = window.location?.hash ?? '';
      if (normalisePath(hash) !== '/explore') return;
      const q = queryOf(hash);
      setMode(q.get('ask') ? 'ai' : parseMode(q.get('mode')));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // One gate per mode over the one graph view: a panel's last sync is kept, and reaches the graph only while its mode is open.
  const gates = useMemo(() => (view ? {
    ai: createModeDriver(view, () => modeRef.current === 'ai'),
    relate: createModeDriver(view, () => modeRef.current === 'relate'),
  } : null), [view]);
  // an answer that lights the graph while the sheet is full brings it back to half first, so the chain lands in the visible part
  const toHalf = () => {
    const sh = sheetRef.current;
    if (sh && sh.snap === 'full' && sh.vp.kb === 0) sh.setSnap('half');
  };
  // a Trace menu or search that opens while the sheet is at half takes the full sheet, so its choices show with no scroll (TRACE-LIFE-948)
  const toFull = () => {
    const sh = sheetRef.current;
    if (sh && sh.snap === 'half') sh.setSnap('full');
  };
  const aiGraph = useMemo(() => (gates ? wrapForSheet(gates.ai, toHalf) : null), [gates]);
  const shown = useRef(mode);
  useEffect(() => {
    if (shown.current === mode) return;
    const from = shown.current;
    shown.current = mode;
    if (mode === null) return;
    gates?.[mode].reapply();
    if (from === null) return; // the route's first mode is not a switch: no switch animation
    setSwitched(true);
    // OWNER-1038 (owner #1038): a node picked in Ask is a card pinned on the graph, Ask's own. Trace entered with no company asked for is at its start state (the search, the hint,
    // Browse companies) and holds no node, so the card is closed (the pin hand-over of Back, with no id). A company in Trace (address, pick, click on a node) keeps its view as it was.
    if (mode === 'relate' && from === 'ai' && now.current.subject === null) setPinTo({ source: sourceRef.current, id: null });
  }, [mode, gates]);

  /** Change mode. A saved row handles its own address, including the case. */
  const place = (m: ExploreMode, updateAddress = true) => {
    modeRef.current = m;
    setMode(m);
    if (!updateAddress) return;
    // While the phone sheet holds its history entry the address is not written (that entry must keep the URL of the one below it, or going back
    // changes the hash and the router resets the mode): the write waits for the sheet's onSettled.
    if (sheetRef.current?.holdsEntry()) pendingMode.current = m;
    else writeAddress(m);
  };
  /** Opening a mode ends any pending handover and expands the panel. */
  const choose = (m: ExploreMode, updateAddress = true) => {
    setOpen(true);
    if (m === modeRef.current) return;
    if (modeRef.current === null) setPicked(true);
    place(m, updateAddress);
  };
  // OWNER-1025: work no saved case holds arms the browser's leave dialog and is kept for a reload, which offers it back in a bar at the top of the panel (savecase/useUnsaved.ts)
  const unsaved = useUnsaved({ mode, source, openPanel: (m) => choose(m, false) });
  const writeHeld = () => {
    const m = pendingMode.current;
    const hash = pendingCaseHash.current;
    pendingMode.current = null;
    pendingCaseHash.current = null;
    if (m) writeAddress(m);
    else if (hash !== null) window.history.replaceState(window.history.state, '', hash);
  };
  const writeCaseAddress = (hash: string, replace: boolean) => {
    const held = sheetRef.current?.holdsEntry();
    if (held) {
      // Reuse the sheet's history entry, then apply the current case address to the page when the sheet closes.
      pendingCaseHash.current = hash;
      if (!replace) pendingMode.current = null;
    }
    if (window.location.hash === hash) return;
    if (held || replace) window.history.replaceState(window.history.state, '', hash);
    else window.location.hash = hash;
    if (held && !replace) window.dispatchEvent(new Event('hashchange'));
  };
  // the route, once decided: its mode (and address), unless a tab was picked first; and for a company question Trace's report on that company
  // (also behind a picked With AI, so the report is there if the user turns to Trace). It is the page's own pick, so it is no Back step.
  useLayoutEffect(() => {
    if (!route) return;
    applied.current = route;
    if (!picked && chosen !== route.mode) place(route.mode); // the mount wrote firstMode's address; a route to the other mode rewrites it
    // behind a picked With AI the report only takes the company: the address stays the chat's
    if (route.mode === 'relate') { if (modeRef.current === 'relate') pickSubject(route.company.id, false); else setSubject(route.company.id, false); }
  }, [route]);

  // The graph, asked for once per door. FX0-T3 item 3: when the handed-over question's route waits for it, it is asked for in a layout
  // effect, so a graph the Landing already loaded lands within microtasks and the route is decided before the first paint (no neutral frame).
  // Any other visit asks after the first paint, as before, so its first frame is not held back by the graph's first draw. A handed company
  // question routed without the graph (a worked example) waits a frame and a task: its plain effect can run before the paint (Preact runs a
  // component's pending effects when it renders again, as it does when the route's facts come in), and the kept graph would then be drawn
  // before the first frame.
  const routeFirst = useRef(routing);
  const graphAsk = useRef<{ backend: typeof backend; stop: () => void } | null>(null);
  const askGraph = () => {
    if (graphAsk.current?.backend === backend) return;
    graphAsk.current?.stop();
    let live = true;
    const from = sourceRef.current;
    backend.graph().then((g) => live && setRead({ source: from, data: g, failed: false }), () => live && setRead({ source: from, data: null, failed: true }));
    graphAsk.current = { backend, stop: () => { live = false; } };
  };
  useLayoutEffect(() => { if (waitsForGraph) askGraph(); }, [waitsForGraph]);
  useEffect(() => {
    if (!routeFirst.current || typeof requestAnimationFrame !== 'function') { askGraph(); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => { timer = setTimeout(askGraph, 0); });
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [backend]);
  useEffect(() => () => graphAsk.current?.stop(), []);
  const dataRef = useRef(data);
  dataRef.current = data;
  // R1 W3: Relate starts in this tab after the first paint where shouldAutoStart allows (never with Save-Data or under 4 GB): the one start.
  // The local app's door runs Relate itself. R2 W5b: the engine and the header follow the tab runtime (modeHead.ts tabHead, engineFor).
  const relateRoute = TARGET === 'site' ? 'explore' : 'local';
  useRelateAutoStart(relateRoute, 'demo');
  const tabState = useRelateTab('demo');
  const [waited, setWaited] = useState(false); // a Run waited 10 s for Relate and the page answered it: the page words for this visit
  const tab = tabHead({ wired: RELATE_TAB_WIRED && TARGET === 'site', door: health?.door, pending: !settled, allowed: autoStartsHere(relateRoute), state: tabState, waited, sameStore: !!health && tabState.s === 'ready' && sameStore(health, tabState.store, 'demo') });
  // R1 fix (design sec 4): an in-memory (rw_memory) store is not ready for a proof, as the report below and Company.tsx treat it: both reads of the page's own store need a read-only one
  const proofState = tabState.s === 'ready' && tabState.store.mode === 'rw_memory' ? OFF : tabState;
  const storeCounts = useStoreCounts(tab.kind === 'ready' ? proofState : OFF); // 16d + R1 S2: the chips and the store line's figures, from Relate's reads of the page's own store; null until Relate is ready on it
  // The engine for this door (Relate in the tab while it starts or is ready, else the page's own walkers): the chat's header and its whole-graph questions read it
  const built = useMemo(() => engineFor(health, backend, data, RELATE_TAB_WIRED, tab.kind === 'starting' || tab.kind === 'ready' ? tabRuntime('demo') : null, () => setWaited(true)), [health, backend, data, tab.kind]);
  // R2 W5b fix1 (guard review MUST-1): while the header says Relate is starting and Health has not answered (DEV-4, no flash), no engine answers:
  // engineFor has no Health, so it could only give the page's, under the Relate words.
  const engine = tab.kind === 'starting' && !health ? null : built;
  // REVIEW-OPUS-S9-1203 P1-1: a saved case plays its example as soon as Health's example list is in, before the graph. A live example then waits
  // for the engine's whole-graph runner instead of failing; only a failed graph read fails it. Refs, so a run started from an older render still sees the engine.
  type Whole = Parameters<typeof runLiveExample>[1];
  const wholeNow = useRef<{ whole: Whole | null; failed: boolean }>({ whole: null, failed: false });
  wholeNow.current = { whole: built?.whole ?? null, failed: graphFailed };
  const wholeWaiters = useRef<{ resolve: (w: Whole) => void; reject: (e: Error) => void }[]>([]);
  useEffect(() => {
    const { whole, failed } = wholeNow.current;
    if (!whole && !failed) return;
    for (const w of wholeWaiters.current.splice(0)) if (whole) w.resolve(whole); else w.reject(new Error('The graph could not load.'));
  }, [built, graphFailed]);
  const wholeForLive = (): Promise<Whole> => {
    const { whole, failed } = wholeNow.current;
    if (whole) return Promise.resolve(whole);
    if (failed) return Promise.reject(new Error('The graph could not load.'));
    return new Promise((resolve, reject) => { wholeWaiters.current.push({ resolve, reject }); });
  };
  // R3b: the graph's source (Relate picks the ids while it is ready in this tab), its run line's phase, and the line's Start starter
  const graphTab = waited && tabState.s === 'ready' && health && sameStore(health, tabState.store, 'demo') ? { kind: 'ready' as const } : tab;
  const phase = phaseForGraph(graphTab, tabState, relateRoute);
  const stage = useExploreGraph(data, phase, proofState);
  const stagePhase = stage.failed ? 'failed' : stage.reading && phase === 'ready' ? 'starting' : phase;
  const stageRelate = useGraphSource(stagePhase, stage.graph);
  const reportWorld = useWorld('demo', 0, reportOpen);
  const reportIndex = useMemo(() => reportOpen && data ? indexGraph(data) : null, [data, reportOpen]);
  // TRACE-LIFE-948 fix (f), owner #950: the subject picked in the report (the Person example, say) goes into a saved case, so the case reopens on it
  const reportShown = mode === 'relate' && !fileOpen;
  useEffect(() => {
    const t = caseSubject(subject);
    caseBridge.setSubject(reportShown && subject ? { t, name: reportIndex?.nodes.get(subject)?.text ?? t ?? subject } : null);
  }, [reportShown, subject, reportIndex]);
  useEffect(() => () => caseBridge.setSubject(null), []);
  const world = reportWorld.state === 'ready' && reportWorld.world.dataset.manifest_sha256 === health?.store.sha ? reportWorld.world : undefined;
  const reportReady = tabState.s === 'ready' && tabState.store.mode !== 'rw_memory' && health && sameStore(health, tabState.store, 'demo');
  const reportEngine = useMemo(() => engineFor(reportReady ? health : null, backend, data, RELATE_TAB_WIRED, reportReady ? tabRuntime('demo') : null), [health, backend, data, reportReady]);
  /** The report moves to `id` and the address says so (with no hashchange, so the address rule above does not write it again). A pick is a Back step; Back is not. */
  const pickSubject = (id: string | null, step = true) => {
    setSubject(id, step);
    if (typeof window !== 'undefined') window.history.replaceState(null, '', modeHref('relate', id, storeNow(sourceRef.current)));
  };
  // Back: the framing is held for the picture of the step's centre (the graph sets it when that picture comes, follows that node while it settles
  // and keeps it while the report's answers come in), the size step and the pinned card come back, the report opens on its subject with the section
  // that was kept, and the address agrees.
  const goBack = () => {
    const to = steps.pop();
    setCanBack(steps.size() > 0);
    if (!to) return;
    const v = viewRef.current;
    if (v && to.focus !== null) {
      if (to.framing) v.holdCamera?.(to.framing);
      if (to.step && to.step !== v.getSize()) v.setSize(to.step, to.focus);
    }
    setPinTo({ source: sourceRef.current, id: to.pin });
    setSectionTo(to.section);
    pickSubject(to.subject, false);
  };
  /** A click on a company in the graph, while Trace is open, moves the report to it. */
  const pickFromGraph = (id: string) => {
    if (modeRef.current !== 'relate') return;
    if (reportIndex && subjectKind(reportIndex, id)) pickSubject(id);
  };

  // OWNER-963 (owner #963): the facts of the loaded data (file name, figures, Relate's read time), said behind the "?" button next to Save case. They were a strip over the graph:
  // the store line, the count chips, the picture's read line with its Cypher and the data tag. The figures are Relate's own once it counted this store in the tab (R1 S2,
  // useStoreCounts: the demo, or the open file, which tabRuntime('demo') is while one is open); the store's counts from Health before that.
  const facts = dataFacts({
    name: fileName ?? BYOD.facts.demoFile,
    demo: !fileOpen,
    counts: health?.store.counts,
    relate: storeCounts ? { chips: storeCounts.chips, links: storeCounts.links, ms: storeCounts.ms } : null,
  });

  /** Leaving the answer: a click on the empty graph, or Escape. The chat hub forgets the answer (it clears the graph too), so a later hover
   *  in and out of the old answer lights nothing. */
  const leave = () => {
    if (modeRef.current === 'ai') setCleared((n) => n + 1);
    else setRelateCleared((n) => n + 1);
  };
  // OWNER-1034 B: the demo's recorded answers. They are about the demo's companies, so they are offered on the demo and with a file open (where the note above says they are the
  // demo's), and on no other door. A recorded answer is built from its record: it asks the store nothing, so it plays on any door. Everything else plays as it did: the tab runs the demo's
  // Brindle and S9's live ones on the demo; with a file open the chat's own replay answers.
  const onDemo = Boolean(health && health.door !== 'local' && demoExamplesFor(health));
  const runExample: NonNullable<Parameters<typeof ChatPanel>[0]['runExample']> = (item) => {
    if (isRecordedExample(item)) return runRecordedExample(item);
    if (!onDemo) return Promise.resolve(undefined);
    return !isLiveExample(item) ? runDemoExample(item, health!.store.sha) : wholeForLive().then((whole) => runLiveExample(item, whole));
  };
  // OWNER-1068: the paragraph of verified facts that opens an example's answer. A recorded answer carries its own (it asks no store, so it plays on any door); Brindle, the first worked
  // example, is told from the page's fixed reads, and the three live examples are about the whole graph. Relate in this tab reads them when it is ready now; otherwise the page's own walkers
  // do, over its graph, so the paragraph never holds an answer back. With a file open, or for the refused example, there is none.
  const summarize: NonNullable<Parameters<typeof ChatPanel>[0]['summarize']> = async (item) => {
    if (isRecordedExample(item)) return recordedSummary(item);
    const subjects = !onDemo ? null : item.id === DEMO_EXAMPLE.id ? [DEMO_OWNERS.values.company] : isLiveExample(item) ? [] : null;
    const reader = subjects === null ? null : engine && tab.kind === 'ready' ? engine : data ? createPageEngine(data) : null;
    return reader && subjects ? summaryOf(reader, subjects) : null;
  };
  const hide = mode === null ? L.explore.panelHide : mode === 'ai' ? L.explore.chatHide : L.explore.relateHide;
  const show = mode === null ? L.explore.panelShow : mode === 'ai' ? L.explore.chatShow : L.explore.relateShow;

  const tabs = <><ModeTabs mode={mode} onChange={choose} ids={IDS} /><SaveCase mode={mode} source={source} facts={facts} openPanel={(m) => choose(m, false)} writeAddress={writeCaseAddress}>{TARGET === 'site' ? <FileControl switchInRow={phone} /> : null}</SaveCase></>; // the bar's controls: the tabs, and Save case beside them (savecase/), bound to the store on screen, with the file button in the same group (owner #953)
  const sheetOpen = phone && sheet.snap !== 'closed';
  const byod = TARGET === 'site' ? <div class="explore-byod"><OpenData switchInRow={phone} /></div> : null;

  return (
    // a case waiting in the bridge is taken only by the page parts of the store on screen (savecase/bridge.ts), even after the page was left and the store changed elsewhere
    <CaseStore.Provider value={storeNow(source)}>
    <main class="explore" ref={mainRef} data-route="explore" data-report-view={reportOpen ? '' : undefined} data-chat={open ? 'open' : 'closed'} data-unsaved={unsaved.armed ? '' : undefined} {...(mode ? { 'data-mode': mode } : { 'data-routing': '', 'aria-busy': 'true' })} {...(switched ? { 'data-switched': '' } : {})} onKeyDown={(e) => { if (e.key === 'Escape') leave(); }}>
      {/* The graph starts directly below the site header; the page ground carries no decoration (R2 item 3, D-58). */}
      <h1 class="explore-title" ref={title} tabIndex={-1}>{P.explore.title}</h1>
      <section class="explore-graph" ref={graphRef} aria-label={P.explore.graph}>
        <div class="explore-stage">
          {!phone ? <div class="explore-stage-head" ref={headRef}>{tabs}<button
            type="button" class="explore-toggle" data-control="chat-toggle" aria-expanded={open ? 'true' : 'false'} aria-controls="explore-chat-panel"
            aria-label={open ? hide : show} title={open ? hide : show}
            onClick={() => setOpen(!open)}
          ><svg class="explore-toggle-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M12.5 3.5v13" stroke="currentColor" stroke-width="1.6" /><path d={open ? 'M7.5 8l2 2-2 2' : 'M9.5 8l-2 2 2 2'} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg></button>{byod}</div> : null}
          {/* keyed to the store: a swap gets a fresh canvas, so no graph, card or highlight of the other store stays drawn on it */}
          <GraphPanel key={source} data={stage.graph} initialSize="1k" onSelect={(id) => { if (id === null) leave(); else pickFromGraph(id); }} onView={setView} relate={stageRelate}
            pin={pinTo?.source === source ? pinTo : null} onPin={(id) => { now.current.pin = id; }} />
        </div>
        {phone ? <SheetOpener mode={mode} expanded={sheetOpen} controls={SHEET_ID} onOpen={() => sheet.open()} btnRef={openerRef} /> : null}
      </section>
      <BottomSheet phone={phone} sheet={sheet} mode={mode} rootRef={sheetRoot} titleRef={sheetTitle} tabs={tabs}>
        {/* Escape inside the chat (the field, or while the mic listens) belongs to the chat: it must not clear the graph. On a phone it also
            closes the sheet, unless something inside (the voice, a popover) used it first. */}
        <PanelEdge page={mainRef} panel={sheetRoot} open={open} />
        {unsaved.bar && (phone || open) ? <UnsavedBar onRestore={unsaved.restore} onSave={unsaved.saveAs} onDiscard={unsaved.discard} /> : null}
        {phone ? byod : null}
        <div class="explore-chat-panel" id="explore-chat-panel" hidden={!phone && !open} onKeyDown={(e) => { if (e.key === 'Escape') { sheet.onEscape(e); e.stopPropagation(); } }}>
          <div class="explore-mode-panel" id={IDS.ai.panel} role="tabpanel" aria-labelledby={IDS.ai.tab} hidden={mode !== 'ai'}>
            {fileOpen ? <p class="explore-ask-file-note" data-byod="ai-note">{BYOD.aiNote}</p> : null}
            {fileOpen && backend.keys ? <p class="explore-ask-file-note" data-byod="ai-send">{BYOD.aiSend}</p> : null}
            <ChatPanel
              key={source} backend={backend} graph={aiGraph} detached={fileOpen} allowance={ALLOWANCE_FIXTURE} open={(phone ? sheetOpen : open) && mode === 'ai'} initialAsk={ask} clearSignal={cleared} showTiming={isRealStore(health)}
              showAllowance={false} starting={tab.kind === 'starting' || (tab.kind === 'ready' && (stage.reading || !stage.graph))} examplesOnly={!aiLive(health)} head={modeHead('ai', health?.agent, agentRanBy(engine?.ranBy))} traceRuns={traceRuns(tab, engine?.ranBy)}
              exampleIndex={fileOpen ? DEMO_EXAMPLES : withLiveExamples(demoExamplesFor(health))} ways={{ trace: () => choose('relate'), insights: hrefFor('insights') }} keyCard={settled} keys={backend.keys}
              backdrop={<><DecoNodes surface="chat-top" /><DecoNodes surface="chat-bottom" /></>}
              {...(onDemo || fileOpen ? { runExample, summarize, recorded: RECORDED_INDEX } : {})}
              {...(speech !== undefined ? { speech } : {})}
            />
          </div>
          <div class="explore-mode-panel" id={IDS.relate.panel} role="tabpanel" aria-labelledby={IDS.relate.tab} hidden={mode !== 'relate'}>
            {reportIndex ? <Report key={subject ?? 'default'} index={reportIndex} world={world} subjectId={subject} onPick={pickSubject} engine={reportEngine}
              active={mode === 'relate'} graph={gates?.relate ?? null} onShow={toHalf} onRoom={phone ? toFull : undefined} clearSignal={relateCleared} fictional={!fileOpen} storeSha={tabState.s === 'failed' || (tabState.s === 'ready' && !reportReady) ? undefined : health?.store.sha}
              start={stageRelate.onStart ?? undefined} onBack={goBack} canBack={canBack} pin={sectionTo} onPin={(id) => { now.current.section = id; if (sectionTo !== null) setSectionTo(null); }} /> : <p role="status">{graphFailed ? 'The report data could not load.' : 'Loading the ownership report…'}</p>}
          </div>
        </div>
      </BottomSheet>
    </main>
    </CaseStore.Provider>
  );
}
