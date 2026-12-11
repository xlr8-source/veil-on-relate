// Test helpers (never imported by the app): has the shipped demo graph drifted from the snapshot it was built from, and does it
// hold only invented company numbers.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** null when the shipped meta names the manifest of `snapshotDir`; otherwise what is wrong. Null too when there is no snapshot folder to compare with. */
export function manifestDrift(snapshotDir: string, meta: { snapshot?: { manifest_sha256?: string } }): string | null {
  const manifest = join(snapshotDir, 'manifest.json');
  if (!existsSync(manifest)) return null;
  const actual = createHash('sha256').update(readFileSync(manifest)).digest('hex');
  const shipped = meta.snapshot?.manifest_sha256;
  return shipped === actual ? null : `web/public/data/demo was built from manifest ${shipped}, but ${manifest} is ${actual}: run npm --prefix web run build:data -- snapshots/demo`;
}

/** The company numbers of a graph that do not start with ZZ (the invented range). Empty for the demo world. */
export function nonInventedCompanies(graph: { nodes: { label: string; sub: string | null; id: string }[] }): string[] {
  return graph.nodes.filter((n) => n.label === 'Company' && !(n.sub ?? '').startsWith('ZZ')).map((n) => n.id);
}
