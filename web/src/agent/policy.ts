// O1 in code (STEP3 S4, design sec 6; owner 18 Nov, R1 ruled: Relate in the browser first, and this file stays strict until he rules
// otherwise). The agent may use the page's own tools (ranBy 'page', the JS walkers) only on the Vite dev server (`npm run dev`) with
// VITE_AGENT_PAGE_TOOLS=1, which step 3 uses. "The dev server" is Vite's own command, compiled in as __DEV_SERVER__ by vite.config.ts
// (STEP3 S5-GATE, S4 review SHOULD-1), not NODE_ENV: every `vite build` compiles it false, a NODE_ENV=development build included, and
// refuses to start with VITE_AGENT_PAGE_TOOLS set. So no build on the page engine can report 'hosted', and "AI + Relate" can never show
// over the page's walkers. scripts/check-bundle.mjs --hosted reads the rule compiled off in the hosted chunk (DEV_SERVER:!1). A Relate
// engine (relate_local, relate_tab once W5b wires Relate in the tab) is always allowed.
import type { RanBy } from '../relate/engine';

/** True only in code Vite compiled for its dev server (vite.config.ts: command === 'serve'). Under vitest it is a global, true. */
declare const __DEV_SERVER__: boolean;

/** The build env this policy reads: the dev-server constant, Vite's DEV (false in a NODE_ENV=production build) and the flag. */
export interface PolicyEnv { DEV_SERVER?: boolean; DEV?: boolean; VITE_AGENT_PAGE_TOOLS?: string }

/** Page tools are allowed on the dev server (DEV_SERVER and DEV both true) with the flag exactly "1", and nowhere else. */
export function pageToolsAllowed(env: PolicyEnv): boolean {
  return env.DEV_SERVER === true && env.DEV === true && env.VITE_AGENT_PAGE_TOOLS === '1';
}

/**
 * This build's answer. Every `vite build` has DEV_SERVER false, so this is false in any build, whatever NODE_ENV and the flag say. Code
 * loaded without the Vite config has no constant at all, and that counts as false too.
 */
export const ALLOW_PAGE_TOOLS: boolean = pageToolsAllowed({
  DEV_SERVER: typeof __DEV_SERVER__ === 'undefined' ? false : __DEV_SERVER__,
  DEV: import.meta.env.DEV,
  VITE_AGENT_PAGE_TOOLS: import.meta.env.VITE_AGENT_PAGE_TOOLS,
});

/** Whether the agent may run on this engine: a Relate engine always; the page engine (and anything not known as Relate) only with page tools. */
export function allowAgent(engine: { ranBy: RanBy }, allowPageTools: boolean): boolean {
  return engine.ranBy === 'relate_local' || engine.ranBy === 'relate_tab' || allowPageTools;
}
