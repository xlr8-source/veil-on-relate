import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { readByodData, readSiteFacts } from './scripts/site-facts.mjs';
import { BRAND_ASSETS } from './src/brandSwitch';
import { BRAND_LINE } from './src/brand';
// @ts-expect-error the script is plain .mjs with no declaration file
import { DIST_BRAND_NAMES } from './scripts/check-bundle.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const BRAND_FOLDER = resolve(root, 'brand-neo4j');

function siteFacts(): Plugin {
  const id = 'virtual:site-facts';
  const resolvedId = '\0' + id;
  return {
    name: 'site-facts',
    resolveId(source) {
      if (source === id) return resolvedId;
    },
    load(source) {
      if (source !== resolvedId) return;
      return `export const SITE_FACTS = ${JSON.stringify(readSiteFacts(root))};
export const BYOD_DATA = ${JSON.stringify(readByodData(root))};`;
    },
  };
}

/** Both HTML entries write `%BRAND_LINE%` as their title; this puts the brand line (src/brand.ts) there, so the name is typed in one place only. */
export function brandTitle(): Plugin {
  return {
    name: 'brand-title',
    transformIndexHtml: { order: 'pre', handler: (html: string) => html.replaceAll('%BRAND_LINE%', BRAND_LINE) },
  };
}

/**
 * With the brand switch on, put the five shipped files of web/brand-neo4j/ into the output as `brand-neo4j/<name>`, byte for byte (no hashing, no
 * inlining, no re-encoding). Nothing else from that folder is copied (not SOURCES.json). With the switch off the plugin is not added.
 * It runs in a build only (the dev server and vitest never read the folder). A tree with a file missing stops at the start with a plain
 * message, not a raw file error at the end. The five are the bundle gate's list (DIST_BRAND_NAMES, scripts/check-bundle.mjs): the three official files,
 * and beside them the Apache-2.0 text and the notice, which Apache-2.0 asks for wherever the files are distributed. SOURCES.json stays in the repo.
 */
function brandFiles(folder: string): Plugin {
  const names: string[] = DIST_BRAND_NAMES;
  return {
    name: 'brand-neo4j-files',
    apply: 'build',
    buildStart() {
      const missing = names.filter((name) => !existsSync(resolve(folder, name)));
      if (missing.length) this.error(`brand files are missing from ${folder}: ${missing.join(', ')}. Every build ships ${names.join(', ')} from web/brand-neo4j/; restore them, or set BRAND_ASSETS to false in src/brandSwitch.ts.`);
    },
    generateBundle() {
      for (const name of names) {
        this.emitFile({ type: 'asset', fileName: `brand-neo4j/${name}`, source: readFileSync(resolve(folder, name)) });
      }
    },
  };
}

/**
 * Brand switch off: the Neo4j logo (owner #995, Landing.tsx) resolves to nothing, so a build holds no Neo4j mark and the credits draw no image. A Vite asset import
 * is emitted whether or not its branch is dead, so the switch needs this to keep "off" meaning no mark.
 */
function noNeo4jLogo(): Plugin {
  return { name: 'brand-off-neo4j-logo', enforce: 'pre', load: (id) => (/neo4j-logo\.svg/.test(id) ? 'export default null;' : null) };
}

/** The flag that lets the AI use the page's own query code (src/agent/policy.ts, O1). It is for the dev server only. */
export const PAGE_TOOLS_ENV = 'VITE_AGENT_PAGE_TOOLS';

/**
 * STEP3 S5-GATE (S4 review SHOULD-1): `vite build` refuses to start when VITE_AGENT_PAGE_TOOLS is set to any value, in the shell or in a
 * web/.env* file (the env as Vite itself resolved it for this mode). A build compiles __DEV_SERVER__ false (makeConfig), so the flag could
 * not turn page tools on there anyway: a build that asks for them stops with a plain message instead of quietly building without them.
 * S5-GATE-FIX (review S-1): in the public mode (the site you deploy: make web-public, make web-hosted) it also refuses a build that is not
 * a production build. Vite takes NODE_ENV from the shell or from a NODE_ENV=development line in a web/.env* file, and a development build
 * ships this checkout's absolute source paths (esbuild's jsxDEV records). The flag is checked first.
 * Vite runs it in builds only, never on the dev server (where the flag is meant) or under vitest.
 */
export function pageToolsDevOnly(): Plugin {
  let flag: unknown;
  let devPublic: string | null = null;
  return {
    name: 'page-tools-dev-only',
    apply: 'build',
    configResolved(c) {
      flag = c.env[PAGE_TOOLS_ENV];
      devPublic = c.mode === PUBLIC_MODE && !c.isProduction ? String(process.env['NODE_ENV']) : null;
    },
    buildStart() {
      if (flag !== undefined) this.error(`${PAGE_TOOLS_ENV} is for the dev server only (npm run dev), so vite build refuses to start with it set (to ${JSON.stringify(flag)}). Unset it in your shell and in any web/.env file, then build again.`);
      if (devPublic !== null) this.error(`the public build (vite build --mode public: make web-public, make web-hosted) is the site you deploy, so it must be a production build: vite build refuses to start with NODE_ENV=${JSON.stringify(devPublic)} (set in your shell or in a web/.env* file). A development build ships this checkout's absolute source paths. Unset NODE_ENV in your shell and remove it from any web/.env file, then build again.`);
    },
  };
}

/** The deployable site: `vite build --mode public` (`npm run build:public`). The site target, into dist-public, then scripts/check-bundle.mjs gates it. */
export const PUBLIC_MODE = 'public';
/** The Cloudflare Pages site: `vite build --mode pages` (`npm run build:pages`, `make web-pages`) into dist-pages. No key slot: __PAGES__ is true (src/app/target.ts). */
export const PAGES_MODE = 'pages';

type BrandOpts = { brand?: boolean; brandDir?: string }; // brand: the tests build the off state with it; brandDir: tests only (a missing folder)
/** `command` is Vite's own (the default export passes it): 'serve' only for the dev server. Missing (the tests' own builds) is not the dev server. */
type MakeOpts = BrandOpts & { command?: 'serve' | 'build' };

/** The brand state of one build: the constant of src/brandSwitch.ts, for every mode. An explicit `brand` wins (the tests build both states that way). */
export function brandFor(opts: BrandOpts = {}): boolean {
  return opts.brand ?? BRAND_ASSETS;
}

/**
 * Three build modes from one source: `vite build --mode site` (static site, no settings code), `--mode local-app` (the bundle
 * a local server would ship; no `ubograph serve` exists yet) and `--mode public` (the site as deployed, dist-public). Every other mode, the dev server and the
 * tests included, is the site target. The brand switch (src/brandSwitch.ts) is read through brandFor: `__BRAND__` is defined into the
 * code and the folder copy above is added only when it is on.
 * `makeConfig(mode, { brand })` lets the tests build either state without editing the source. JSX goes through esbuild with the Preact runtime (jsxImportSource): no preset or plugin, so no extra dependency.
 * `__DEV_SERVER__` (STEP3 S5-GATE) is true only when Vite runs its dev server (command 'serve', vitest too) and false in every build,
 * whatever NODE_ENV says: the tool rule of src/agent/policy.ts reads it, and pageToolsDevOnly above refuses the page tools flag in a build
 * (and, in the public mode, a build that is not a production build).
 */
export function makeConfig(mode: string, opts: MakeOpts = {}): UserConfig {
  const local = mode === 'local-app';
  const brand = brandFor(opts);
  return {
    root,
    plugins: [brandTitle(), pageToolsDevOnly(), siteFacts(), ...(brand ? [brandFiles(opts.brandDir ?? BRAND_FOLDER)] : [noNeo4jLogo()])],
    base: './',
    esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
    define: { __TARGET__: JSON.stringify(local ? 'local' : 'site'), __BRAND__: JSON.stringify(brand), __DEV_SERVER__: JSON.stringify(opts.command === 'serve'), __PAGES__: JSON.stringify(mode === PAGES_MODE) },
    server: { fs: { allow: [root, resolve(root, '..', 'contracts'), resolve(root, '..', 'cypher')] } }, // web/, contracts/ and cypher/ (the tab store's load texts) only; the repo root stays closed
    worker: { format: 'es' },                                  // the Relate worker is a module worker (design note S2-wiring-design sec 2)
    optimizeDeps: { exclude: ['@relate/relate-wasm'] },        // dev server: keep the wasm package out of the pre-bundle so its wasm URL stays real
    build: {
      outDir: mode === PUBLIC_MODE ? 'dist-public' : mode === PAGES_MODE ? 'dist-pages' : local ? 'dist-local' : 'dist-site',
      emptyOutDir: true,
      rollupOptions: { input: { landing: resolve(root, 'index.html'), app: resolve(root, 'app/index.html'), bench: resolve(root, 'bench/index.html') } },
    },
    test: { environment: 'node', include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts'] }, // worker/: the door Worker (design STEP3-BUILD sec 3)
  } as UserConfig;
}

export default defineConfig(({ command, mode }) => makeConfig(mode, { command }));
