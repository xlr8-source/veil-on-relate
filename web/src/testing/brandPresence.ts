// Test helper (never imported by the app), STEP4-BRAND fix3: skip a test, with its reason, when this tree lacks a private brand file.
// Only the public tree lacks them (make public-tree; a clone of the public repo too). The guard in brandSwitch.test.ts (and in scripts/publish-check.test.mjs)
// fails in the private repo when one is gone (or both, where git tracks them), so these skips can never hide a deleted file there.
// @ts-expect-error the script is plain .mjs with no declaration file
import { SKIP_NO_FOLDER, SKIP_NO_LOGO, SKIP_NO_MARKS } from '../../scripts/brand-presence.mjs';

/** SOURCES.json of the brand folder is missing: the private repo holds it, the public tree does not (false when it is here). */
export const NO_FOLDER: string | false = SKIP_NO_FOLDER;
/** The Neo4j logo of the Landing credits is missing. */
export const NO_LOGO: string | false = SKIP_NO_LOGO;
/** Either of them is missing: the publish and bundle gates load their marks from both. */
export const NO_MARKS: string | false = SKIP_NO_MARKS;
/** Skip this test with the reason when the file it reads is missing; do nothing when it is here. */
export function needs(ctx: { skip: (note?: string) => void }, reason: string | false): void {
  if (reason) ctx.skip(reason);
}
