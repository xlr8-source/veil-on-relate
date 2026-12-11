// The open-source stack the Landing credits. A static list, guarded by stack.test.ts against web/THIRD-PARTY.md and package.json:
// every entry must exist there with the same licence, and every runtime dependency of package.json must be listed.
// `scope` keeps the claim true (ruling T7, copy M1): 'page' = imported by the page's own code, so it ships in the bundle today;
// 'later' = a runtime dependency that nothing in the page imports yet (the local and tab builds use it). stack.test.ts checks both.
export type StackScope = 'page' | 'later';
/** `tile: false`: credited in web/THIRD-PARTY.md only, no tile on the Landing's wall (force-graph, ORBIT RULING 28 Nov item 2). */
export interface StackItem { name: string; licence: string; what: string; scope: StackScope; tile?: false }

export const STACK: readonly StackItem[] = [
  { name: 'preact', licence: 'MIT', what: 'the page', scope: 'page' },
  { name: 'sigma', licence: 'MIT', what: 'the graph drawing', scope: 'page' },
  { name: 'graphology', licence: 'MIT', what: 'the graph data in the browser', scope: 'page' },
  { name: 'd3-force', licence: 'ISC', what: 'the graph layout', scope: 'page' },
  { name: 'force-graph', licence: 'MIT', what: 'the graph physics', scope: 'page', tile: false },
  { name: '@relate/relate-wasm', licence: 'Apache-2.0', what: 'the embedded Relate graph engine', scope: 'page' }, // R1 W3: the tab runtime starts it (client.ts)
];
