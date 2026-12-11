/// <reference types="vite/client" />

// The two build-time settings of the live With AI path (STEP3 S4, design sec 3 and sec 6). Both unset: the fixture door, today's build.
interface ImportMetaEnv {
  /** The door Worker's URL. Unset or empty (the clone, the fresh-clone setup, the public build): the fixture door alone, and no agent code ships. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  readonly VITE_AGENT_URL?: string;
  /** "1" lets the agent use the page's own tools, on the dev server only (agent/policy.ts, O1). `vite build` refuses to start with it set (vite.config.ts). */
  readonly VITE_AGENT_PAGE_TOOLS?: string;
}
