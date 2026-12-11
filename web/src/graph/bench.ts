// Measurement hooks for the S3b bench page ONLY. Reached through a dynamic import behind `import.meta.env.VITE_GRAPH_BENCH`, a
// build-time constant: the site and app builds leave it unset, so the call and this module are stripped (graphBuild.test.ts checks
// the built bundle for every name in here). Never import this file from product code.
//
// It reads the renderer's private state on purpose, so the renderer itself carries no debug API and no counters.
interface Inside {
  sim: { sim: { nodes: { id: string; x: number; y: number; fx?: number | null }[]; alpha: number; settled: boolean; ticks: number; sim: { alpha(): number; alphaTarget(): number; velocityDecay(): number } } } | null;
  graph: { order: number; size: number; forEachNode(f: (id: string, a: Record<string, unknown>) => void): void };
  sigma: { getCamera(): { getState(): unknown } };
  queue: unknown[];
  raf: number;
  lit: Map<unknown, unknown>;
  pulses: Map<unknown, unknown>;
  stage: unknown;
  job: unknown;
}

export interface BenchApi {
  sigma: unknown;
  debug(full?: boolean): Record<string, unknown>;
}

export function attachBench(renderer: object): void {
  const r = renderer as unknown as Inside;
  const api: BenchApi = {
    sigma: (renderer as unknown as { sigma: unknown }).sigma,
    debug(full = false) {
      const s = r.sim?.sim;
      const out: Record<string, unknown> = {
        live: !!s, simNodes: s?.nodes.length ?? 0, alpha: s?.alpha ?? null, settled: s?.settled ?? null, ticks: s?.ticks ?? 0,
        camera: r.sigma.getCamera().getState(), nodes: r.graph.order, edges: r.graph.size, queue: r.queue.length, raf: r.raf !== 0,
        lights: r.lit.size + r.pulses.size, staging: r.stage !== null, job: r.job !== null,
      };
      if (s) {
        // the engine's state, for the click detector (e2e/click-calm.spec.mjs): the d3 numbers, who is pinned, and every hold flag LiveSim has
        const flags: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(s)) {
          if (v instanceof Set) flags[k] = v.size;
          else if (v === null || ['boolean', 'string'].includes(typeof v)) flags[k] = v;
        }
        const pinned = s.nodes.filter((n) => n.fx != null);
        out['engine'] = { alpha: s.sim.alpha(), alphaTarget: s.sim.alphaTarget(), velocityDecay: s.sim.velocityDecay(), pinned: pinned.length, pinnedIds: pinned.slice(0, 5).map((n) => n.id), flags };
      }
      if (full) {
        const ids: string[] = [];
        const xy: number[] = [];
        r.graph.forEachNode((id, a) => { ids.push(id); xy.push(a['x'] as number, -(a['y'] as number)); });
        out['ids'] = ids;
        out['xy'] = xy;
        if (s) out['simNodeList'] = s.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y }));
      }
      return out;
    },
  };
  (globalThis as { __graphBench?: BenchApi }).__graphBench = api;
}
