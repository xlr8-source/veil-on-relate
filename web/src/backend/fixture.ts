// The fixture door: sample data (an invented world, company numbers ZZ...), no network, no clock, no randomness.
// Every answer is a fresh copy, so a caller that edits it cannot change the next one.
// Two worlds behind the one door. With no option it is the hand fixture (6 companies), the world the unit tests are written on. With
// { dataset: 'demo' } (what main.tsx wires, FX0) the graph is the 800-node demo world in web/public/data/demo, loaded on first use as its own
// chunk through the one dataset reader (data/files.ts, R1 S3), and Health names that store: its fingerprint
// and counts (health_demo.json, pinned to the snapshot by demoWorld.test.tsx). The demo has its own worked example and recording.
import type { Envelope, JsonObject } from '../contracts';
import type { Command } from '../contracts/ui';
import { parseUiPayload } from '../contracts/ui';
import agentRun from '../fixtures/agent_run.json';
import agentRunRefused from '../fixtures/agent_run_refused.json';
import demoReplays from '../fixtures/demo-replays.json';
import exploreStep from '../fixtures/explore_step.json';
import graph from '../fixtures/graph.json';
import health from '../fixtures/health.json';
import healthDemo from '../fixtures/health_demo.json';
import replays from '../fixtures/replays.json';
import toolFindCompany from '../fixtures/tool_find_company.json';
import toolOwnersOf from '../fixtures/tool_owners_of.json';
import tryAsking from '../fixtures/try_asking.json';
import { loadGraph } from '../data/files';
import type { AgentRun, Backend, ExploreStep, GraphData, Health, ReplayIndex, ToolResult, TryAsking } from './types';

const copy = <T>(x: unknown): T => structuredClone(x) as T;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const TOOLS: Record<string, unknown> = { find_company: toolFindCompany, owners_of: toolOwnersOf };
const loadDemoChunk = (): Promise<unknown> => loadGraph('demo');
const RUNS = [agentRun, agentRunRefused] as unknown as AgentRun[];
const loadDemoRecording = () => import('../fixtures/demo-owners.json').then((m) => copy<AgentRun>(m.default));

/** The demo's own worked examples, Brindle first. With a file open Ask still offers them (their recordings play there, detached), so they are named apart from the store check below. */
export const DEMO_EXAMPLES: ReplayIndex = demoReplays;

/** Explore's active database has its own examples. The landing illustration uses the hand fixture index. */
export function demoExamplesFor(health: Health | null | undefined): ReplayIndex | undefined {
  return health?.store.sha === healthDemo.store.sha ? DEMO_EXAMPLES : undefined;
}

function unknownTool(name: string, args: JsonObject): ToolResult {
  const message = 'No tool with that name.';
  const envelope: Envelope = {
    schema: 'ubograph-envelope/1', tool: name, args, ok: false, data: {}, evidence: { nodes: [], edges: [] },
    truncated: false, cypher: [], elapsed_ms: 0, error: { code: 'bad_args', message },
  };
  const ui = parseUiPayload({
    format: 'ubograph-ui/1', source: { kind: 'tool', tools: [], digests: [] }, caption: message,
    components: [{ kind: 'notice', key: 'c0', title: 'Note', refs: { nodes: [], edges: [] }, truncated: false, level: 'error', code: 'bad_args', text: message }],
    sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null }, mascot: null,
  });
  return { envelope, ui };
}

export interface FixtureOptions {
  /** The world the door draws. Absent: the hand fixture. 'demo': the database in web/public/data/demo. */
  dataset?: 'demo';
  /** Tests only: what loads the demo world's graph (default: its own chunk). The door keeps one load of it (see below). */
  loadDemo?: () => Promise<unknown>;
}

export function createFixtureBackend(opts: FixtureOptions = {}): Backend {
  const demo = opts.dataset === 'demo';
  // One load, kept: a later ask (the Landing asks first, then Explore) comes back within microtasks, with no new module request (FX0-T3
  // item 3). A failed load is not kept, so the next ask loads again. The app wires one door, so the Landing and Explore share this load.
  const loadDemo = opts.loadDemo ?? loadDemoChunk;
  let demoLoad: Promise<unknown> | null = null;
  const demoGraph = () => (demoLoad ??= loadDemo().catch((e: unknown) => { demoLoad = null; throw e; }));
  return {
    async health() { return copy<Health>(demo ? healthDemo : health); },
    async graph() { return copy<GraphData>(demo ? await demoGraph() : graph); },
    async tool(name, args) {
      const hit = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
      return hit ? copy<ToolResult>(hit) : unknownTool(name, copy<JsonObject>(args ?? {}));
    },
    async explore(input: { text?: string; command?: Command }) {
      if (!input.text?.trim() && !input.command) throw new Error('explore needs text or command');
      return copy<ExploreStep>(exploreStep);
    },
    async ask(question) {
      if (!question.trim()) throw new Error('ask needs a question');
      if (demo && norm(question) === norm(demoReplays.items[0]!.question)) return loadDemoRecording();
      const hit = RUNS.find((r) => norm(r.replay.question) === norm(question));
      return copy<AgentRun>(hit ?? RUNS[0]);
    },
    async replays() { return copy<ReplayIndex>(replays); },
    async replay(id) {
      if (demo && id === demoReplays.items[0]!.id) return loadDemoRecording();
      const hit = RUNS.find((r) => r.replay.run_id === id);
      if (!hit) throw new Error('no such replay');
      return copy<AgentRun>(hit);
    },
    async tryAsking() { return copy<TryAsking>(tryAsking); },
  };
}
