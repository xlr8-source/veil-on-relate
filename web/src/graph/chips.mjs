import { bandText, edgeInterval } from './bands.mjs';

export function graphNode(label, row) {
  const { id, name, number, country, nationality, country_of_residence: residence } = row;
  if (label === 'Company') return { id, label, text: name ?? number ?? id, sub: number ?? null, badge: null };
  if (label === 'Entity') return { id, label, text: name ?? 'Name not published', sub: country ? `Entity, ${country}` : 'Entity', badge: null };
  return { id, label, text: row.display, sub: nationality && residence ? `${nationality}, lives in ${residence}` : nationality ?? null, badge: null };
}

export function graphEdge(type, row, words) {
  const { id, src, dst } = row;
  if (type === 'CONTROLS') {
    const [lo, hi] = edgeInterval(row.bands);
    return { id, type, src, dst, lo, hi, text: bandText(lo, hi, row.bands, words) };
  }
  return {
    id, type, src, dst, lo: null, hi: null, text: null,
    role: row.role ?? null, role_class: row.role_class ?? null, appointed_on: row.appointed_on ?? null,
  };
}
