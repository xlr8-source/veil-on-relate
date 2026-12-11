// /bench/: the graph benchmark page. The owner opens it on his own laptop, presses Run once and pastes the block it prints.
// It mounts the shipped GraphPanel on the invented demo world (the 800 nodes of the shipped demo; the smoothness gate once used the earlier 9,600-node demo), sends scripted pan, zoom and
// drag gestures to it as pointer and wheel events, and writes the frame gaps down. No network call: the data is in this page's own bundle.
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../theme/tokens.css';
import '../theme/typography.css';
import '../theme/motion.css';
import type { GraphData } from '../backend/types';
import { GraphPanel } from '../graph/GraphPanel';
import type { GraphView } from '../graph/types';
import './bench.css';
import { dragTarget, drag, idleGaps, longTaskSupported, pan, settle, sleep, zoom, type Gesture, type Stage } from './harness';
import { buildReport, formatText, toJson, type CellResult, type Env, type Motion, type ViewInfo } from './report';
import { RUN_MS } from './paths';
import { intervalOf, poolCell, refreshFromIdle, type RunInput } from './stats';

const params = new URLSearchParams(location.search);
/** `?runs=1&motions=drag` shortens a run for a quick look; the owner uses the plain address. */
const RUNS = Math.max(1, Math.min(3, Number(params.get('runs')) || 3));
const MOTIONS = (params.get('motions')?.split(',') ?? ['pan', 'zoom', 'drag']).filter((m): m is Motion => m === 'pan' || m === 'zoom' || m === 'drag');
const MOVED_PX = 5; // a gesture that moved nothing measured nothing

const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.setAttribute('data-theme', theme);

function webglRenderer(): string {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2') ?? (c.getContext('webgl') as WebGLRenderingContext | null);
  if (!gl) return 'no WebGL';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

export interface Done { text: string; json: unknown }
declare global { interface Window { __bench?: { done: boolean; text: string; json: unknown; error: string | null } } }

async function runAll(view: GraphView, el: HTMLElement, data: GraphData, say: (s: string) => void): Promise<Done> {
  const degree = new Map<string, number>();
  for (const e of data.edges) { degree.set(e.src, (degree.get(e.src) ?? 0) + 1); degree.set(e.dst, (degree.get(e.dst) ?? 0) + 1); }
  const st: Stage = { el, view, ids: data.nodes.map((n) => n.id) };

  say('Settling the first picture');
  view.fit();
  await settle(st);
  say('Measuring the refresh rate (2 s, nothing moves)');
  const refresh = refreshFromIdle(await idleGaps(2000));
  const interval = intervalOf(refresh.rate);

  const views: ViewInfo[] = [];
  const raw: { view: string; motion: Motion; runs: RunInput[]; bad: boolean }[] = [];
  for (const step of ['focus', '1k'] as const) {
    const name = step === 'focus' ? 'Focus' : '1k';
    if (step !== 'focus') { say('Growing to the 1k view'); view.setSize('1k'); await sleep(300); await settle(st, 30000); }
    const shown = view.counts().shown;
    views.push({ name, nodes: shown.nodes, edges: shown.edges });
    for (const motion of MOTIONS) {
      const cell = { view: name, motion, runs: [] as RunInput[], bad: false };
      for (let run = 1; run <= RUNS; run++) {
        say(`${name}: ${motion}, run ${run} of ${RUNS} (${RUN_MS / 1000} s)`);
        view.fit();
        await sleep(200);
        await settle(st, 15000);
        let g: Gesture;
        const tag = `bench:${name}:${motion}:${run}`; // user-timing marks, so a trace can be cut to the gesture
        performance.mark(`${tag}:start`);
        if (motion === 'pan') g = await pan(st);
        else if (motion === 'zoom') g = await zoom(st);
        else {
          const target = dragTarget(st, degree);
          if (!target) { cell.bad = true; continue; }
          g = await drag(st, target);
        }
        performance.mark(`${tag}:end`);
        if (g.moved < MOVED_PX) cell.bad = true;
        cell.runs.push({ deltas: g.rec.deltas, longTasks: g.rec.longTasks, work: g.rec.work });
      }
      raw.push(cell);
    }
  }
  view.fit();

  const env: Env = {
    userAgent: navigator.userAgent, devicePixelRatio: window.devicePixelRatio, viewport: { w: window.innerWidth, h: window.innerHeight },
    renderer: webglRenderer(), refresh, longTaskApi: longTaskSupported(),
  };
  const cells: CellResult[] = raw.map((c) => ({
    view: c.view, motion: c.motion, ...poolCell(c.runs, interval), ...(c.bad ? { note: 'a gesture moved nothing visible: do not trust this row' } : {}),
  }));
  const report = buildReport(env, views, cells);
  return { text: formatText(report), json: toJson(report) };
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to the old way */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

function App() {
  const [data, setData] = useState<GraphData | null>(null);
  const [view, setView] = useState<GraphView | null>(null);
  const [status, setStatus] = useState('Loading the demo world');
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState('');
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // the invented demo world sits in this page's own bundle: no request leaves the page
    import('../../public/data/demo/graph.json').then((m) => setData((m.default ?? m) as unknown as GraphData));
  }, []);
  useEffect(() => {
    if (!view || !data) return;
    setStatus('Waiting for the first picture');
    view.ready.then(() => setStatus('Ready. Press Run and leave the mouse and keyboard alone for about two minutes.'));
  }, [view, data]);

  const run = async () => {
    if (!view || !data || running) return;
    const el = stage.current?.querySelector<HTMLElement>('.graph-stage');
    if (!el) return;
    setRunning(true);
    setDone(null);
    window.__bench = { done: false, text: '', json: null, error: null };
    try {
      const d = await runAll(view, el, data, setStatus);
      setDone(d);
      window.__bench = { done: true, text: d.text, json: d.json, error: null };
      setStatus('Done. Copy the block below and paste it back.');
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      window.__bench = { done: true, text: '', json: null, error: msg };
      setStatus(`The run stopped: ${msg}`);
    }
    setRunning(false);
  };

  const flash = async (what: string, text: string) => { setCopied((await copy(text)) ? `${what} copied` : 'Copy failed: select the text and copy it by hand'); };

  return (
    <>
      <header class="bench-bar">
        <h1>Graph benchmark</h1>
        <button type="button" onClick={run} disabled={!view || !data || running} data-bench="run">{running ? 'Running' : 'Run'}</button>
        <span class="bench-status" role="status" data-bench="status">{status}</span>
      </header>
      <div class="bench-stage" ref={stage}><GraphPanel data={data} onView={setView} /></div>
      {done ? (
        <section class="bench-out" data-bench="result">
          <h2>Result: paste this</h2>
          <button type="button" onClick={() => flash('Text', done.text)}>Copy text</button>
          <button type="button" onClick={() => flash('JSON', JSON.stringify(done.json, null, 1))}>Copy JSON</button>
          <span class="bench-note" role="status">{copied}</span>
          <pre data-bench="text">{done.text}</pre>
          <h2>The same as JSON</h2>
          <pre data-bench="json">{JSON.stringify(done.json, null, 1)}</pre>
        </section>
      ) : null}
    </>
  );
}

render(<App />, document.getElementById('root')!);
