// Which private brand files this tree holds (STEP4-BRAND fix3, D-28, changed by D-59 and its follow-up). The private working repo holds SOURCES.json
// beside the five brand files that ship (the Relate lockup, two poses of Archie, the Apache-2.0 text and NOTICE.md), and the Neo4j logo kept as the gate's
// reference (web/src/pages/landing/logos/neo4j-logo.svg). The public tree (`make public-tree`, publish-check.mjs) holds neither of those two
// and keeps the five brand files, so the public tree is "both missing". A clone of the public repo has a .git folder and is still that tree.
// Tests that read one of them skip with the reason below when it is missing. The guard (presenceProblems) fails when exactly one is missing, or
// when both are and git tracks them (the private repo), so a skip in the private repo can never hide a deleted file.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND_DIR, EXTRA_MARKS } from './check-bundle.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRIVATE_FILES = [join(BRAND_DIR, 'SOURCES.json'), ...EXTRA_MARKS];

/** Does git track either private file in this tree? False with no .git of its own, or when git cannot answer (a public clone never tracks them). */
function gitTracks(root) {
  if (!existsSync(join(root, '.git'))) return false;
  try {
    const paths = PRIVATE_FILES.map((f) => relative(REPO, f).split(sep).join('/'));
    return execFileSync('git', ['-C', root, 'ls-files', '--', ...paths], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
  } catch {
    return false;
  }
}

/** A tree read once. `tracked`: git lists SOURCES.json or the Neo4j logo here (the private repo, even with them deleted from disk). */
export function readPresence(root = REPO) {
  const at = (f) => join(root, relative(REPO, f));
  return { folder: existsSync(at(PRIVATE_FILES[0])), logo: EXTRA_MARKS.every((f) => existsSync(at(f))), tracked: gitTracks(root) };
}

export const BRAND_PRESENCE = Object.freeze(readPresence());

/** Why a test skips here: the public tree leaves the brand notices and the Neo4j logo out. */
export const PUBLIC_TREE_NOTE = 'not in this tree: the public tree leaves SOURCES.json of the brand folder and the Neo4j logo out (make public-tree)';

/** Skip reasons, false when the file is here. A test that needs SOURCES.json and the logo (the gate's marks) uses SKIP_NO_MARKS. */
export const SKIP_NO_FOLDER = BRAND_PRESENCE.folder ? false : `web/brand-neo4j/SOURCES.json is ${PUBLIC_TREE_NOTE}`;
export const SKIP_NO_LOGO = BRAND_PRESENCE.logo ? false : `the Neo4j logo (web/src/pages/landing/logos/neo4j-logo.svg) is ${PUBLIC_TREE_NOTE}`;
export const SKIP_NO_MARKS = SKIP_NO_FOLDER || SKIP_NO_LOGO;

/** The guard: one line per private brand file that is missing from the private repo. Empty is good. Both missing and untracked is the public tree. */
export function presenceProblems({ folder, logo, tracked }) {
  if (!folder && !logo && !tracked) return [];
  const why = 'but the private repo must keep both (this tree holds the other one, or git tracks them; a test skip would hide the loss)';
  const out = [];
  if (!folder) out.push(`web/brand-neo4j/SOURCES.json is missing, ${why}`);
  if (!logo) out.push(`web/src/pages/landing/logos/neo4j-logo.svg is missing, ${why}`);
  return out;
}
