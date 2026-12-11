// The dataset axis (D1 note sec 5, created by PAGES-P0 so the analytics pages do not wait for D1-e; D1-e EXTENDS this file, never recreates it).
// This build carries the invented demo dataset only.
export type DatasetId = 'demo';

export interface DatasetInfo {
  id: DatasetId;
  kind: 'invented';
  /** Snapshot dates, yyyy-mm-dd; null for the invented world. */
  dates: { psc: string; companies: string } | null;
  counts: Record<string, number>;
  sha: string;
}

/** Every query value resolves to the one shipped dataset. */
export function parseDataset(q?: string | null): DatasetId {
  void q;
  return 'demo';
}

/** The Explore address of the one shipped dataset. */
export function datasetHref(id: DatasetId): string {
  void id;
  return '#/explore';
}

/** Adds `data=<id>` to a hash address only when `id` is not the default, and never twice. Other keys keep their text untouched. */
export function withDataset(href: string, id: DatasetId, dflt: DatasetId): string {
  const q = href.indexOf('?');
  const base = q < 0 ? href : href.slice(0, q);
  const rest = (q < 0 ? '' : href.slice(q + 1)).split('&').filter((p) => p !== '' && !p.startsWith('data='));
  if (id !== dflt) rest.push(`data=${id}`);
  return rest.length > 0 ? `${base}?${rest.join('&')}` : base;
}
