// Everything that names an official Relate file lives here and nowhere else: the three that ship (D-59). It is imported only behind `BRAND_ON`
// (brand.ts, mascot/registry.ts), so with the switch off no part of this file reaches any build.
// The files are in web/brand-neo4j/ (not under the MIT licence; see NOTICE.md there). They are served from `brand-neo4j/` beside the
// bundle's `assets/` folder: the build copies them unchanged (vite.config.ts), the dev server serves them from the web root.

// Archie has one pose per spot, and a pose is never drawn twice (owner #651, archiePoses.test.tsx). A pose is a face-bearing official image that
// looks clearly different from the others; the kit's faceless arch is the logo shape, and its sparkle flair is the same smile, so neither is one.
/** The Landing's pair figure: Archie typing on a laptop. */
export const ARCHIE_LAPTOP_FILE = 'archie-relate-laptop.webp';
/** The chat avatar: the kit's default Archie, seen from the front and smiling (relate-web public/brand/04_Mascot). */
export const ARCHIE_CHAT_FILE = 'archie-mascot.png';
/** The one Relate logo: the lockup the relatedb.ai header draws, saved as an unchanged image. */
export const LOGO_LIGHT_FILE = 'relate-lockup-light.svg';

/** The Landing pair's Archie. Plain English, says what is seen. */
export const ARCHIE_LAPTOP_ALT = 'Archie, the Relate mascot: a friendly blue and green arch-shaped character typing on a laptop.';
/** The chat avatar's Archie. Plain English, says what is seen. */
export const ARCHIE_CHAT_ALT = 'Archie, the Relate mascot: a friendly blue and green arch-shaped character, smiling, seen from the front.';
/** Empty on purpose: the words beside the logo already name it, so inside the credit link the image is decorative (WCAG H2). */
export const LOGO_ALT = '';
/** The chat avatar file is 512 by 411: width over height. Every size of it is a height and this ratio, so the box is exactly the picture. */
export const ARCHIE_CHAT_RATIO = 512 / 411;
/** The lockup's own viewBox (0 1.1 258.53 33.2). Every size of it is a height and this ratio: scaled only, never stretched. */
export const LOGO_RATIO = 258.53 / 33.2;

/** The address of a brand file. Written as a sum, not a literal, so the bundler leaves the path alone and the build's copy step serves it. */
export function brandFileUrl(name: string): string {
  const rel = '../brand-neo4j/' + name;
  return new URL(rel, import.meta.url).href;
}
