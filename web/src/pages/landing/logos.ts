// The credits wall (owner H5, H6, RV9): a fixed manifest. Tier 1 is Relate by Neo4j (the one official lockup, shown as an image through
// RelateLogo) and Neo4j (its one official logo, drawn in Landing.tsx); tier 2 is every tool really in the stack (web/package.json,
// pyproject.toml). Each tool shows its own official logo file, kept unchanged with its source, licence and sha256 in logos/SOURCES.json.
// A project with no logo file we could fetch shows a clean wordmark in one style, and SOURCES.json says so (graphology). Never a redrawn
// logo. There is no tile for Relate (RV14): Relate and Neo4j are credited above the wall with the big logos. logos.test.ts holds the
// manifest to package.json, pyproject.toml and SOURCES.json.
import d3Logo from './logos/d3-logo.svg?no-inline';
import preactLogo from './logos/preact-logo.svg?no-inline';
import pytestLogo from './logos/pytest-logo.svg?no-inline';
import pythonLogo from './logos/python-logo-only.svg?no-inline';
import sigmaLogo from './logos/sigma-logo.svg?no-inline';
import tsLogo from './logos/ts-logo-128.svg?no-inline';
import viteLogo from './logos/vite-logo.svg?no-inline';
import vitestLogo from './logos/vitest-logo.svg?no-inline';

export type WallGroup = 'page' | 'tools';
/** width and height are the file's own proportions (its viewBox); the style sheet sets the displayed height and lets the width follow. */
export interface WallLogo { src: string; file: string; width: number; height: number }
export interface WallItem {
  name: string;
  /** The package or project it stands for: an npm name, or a Python requirement. */
  pkg: string;
  group: WallGroup;
  /** The project's own official logo file. Exactly one of logo and wordmark is set. */
  logo?: WallLogo;
  /** No logo file could be fetched: the name in the wall's wordmark style (recorded in SOURCES.json "wordmarks"). */
  wordmark?: true;
  /** The licence recorded for it (THIRD-PARTY.md for npm packages); null where the page does not state one. */
  licence: string | null;
}

/** Tier 2. Groups in page order: shipped in the page today (4), used to build and test (5). The page group is stack.ts's page scope minus
 *  relate-wasm, which ships in the page too (R1 W3) but is credited above the wall with the big Relate logo, not as a tile (RV14). */
export const WALL: readonly WallItem[] = [
  { name: 'Preact', pkg: 'preact', group: 'page', logo: { src: preactLogo, file: 'preact-logo.svg', width: 1900, height: 572 }, licence: 'MIT' },
  { name: 'sigma.js', pkg: 'sigma', group: 'page', logo: { src: sigmaLogo, file: 'sigma-logo.svg', width: 270, height: 74 }, licence: 'MIT' },
  { name: 'graphology', pkg: 'graphology', group: 'page', wordmark: true, licence: 'MIT' },
  { name: 'd3-force', pkg: 'd3-force', group: 'page', logo: { src: d3Logo, file: 'd3-logo.svg', width: 116, height: 111 }, licence: 'ISC' },
  { name: 'TypeScript', pkg: 'typescript', group: 'tools', logo: { src: tsLogo, file: 'ts-logo-128.svg', width: 128, height: 128 }, licence: null },
  { name: 'Vite', pkg: 'vite', group: 'tools', logo: { src: viteLogo, file: 'vite-logo.svg', width: 23, height: 14 }, licence: null },
  { name: 'Vitest', pkg: 'vitest', group: 'tools', logo: { src: vitestLogo, file: 'vitest-logo.svg', width: 77, height: 47 }, licence: null },
  { name: 'Python', pkg: 'python', group: 'tools', logo: { src: pythonLogo, file: 'python-logo-only.svg', width: 83, height: 101 }, licence: null },
  { name: 'pytest', pkg: 'pytest', group: 'tools', logo: { src: pytestLogo, file: 'pytest-logo.svg', width: 150, height: 150 }, licence: null },
];
