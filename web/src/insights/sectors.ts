import type { Company } from './flags';
import type { Strip } from './model';
import { compare } from './shape';

// UK SIC 2007 section letters by division.
const SECTIONS: [string, number, number][] = [
  ['A', 1, 3], ['B', 5, 9], ['C', 10, 33], ['D', 35, 35], ['E', 36, 39], ['F', 41, 43],
  ['G', 45, 47], ['H', 49, 53], ['I', 55, 56], ['J', 58, 63], ['K', 64, 66], ['L', 68, 68],
  ['M', 69, 75], ['N', 77, 82], ['O', 84, 84], ['P', 85, 85], ['Q', 86, 88], ['R', 90, 93],
  ['S', 94, 96], ['T', 97, 98], ['U', 99, 99],
];

export function sicSection(code: string): string {
  const division = /^\d\d/.test(code) ? Number(code.slice(0, 2)) : NaN;
  return SECTIONS.find(([, lo, hi]) => lo <= division && division <= hi)?.[0] ?? 'unmapped';
}

export function shapeSectors(companies: readonly Company[], flagged: ReadonlySet<string> | null): Strip['sectors'] {
  const totals = new Map<string, { section: string; all: number; flagged: number | null }>();
  for (const company of companies) {
    const sections = new Set(company.sic.map(sicSection));
    if (!sections.size) sections.add('none');
    for (const section of sections) {
      const total = totals.get(section) ?? { section, all: 0, flagged: flagged === null ? null : 0 };
      total.all++;
      if (total.flagged !== null && flagged?.has(company.id)) total.flagged++;
      totals.set(section, total);
    }
  }
  return [...totals.values()].sort((a, b) => compare(a.section, b.section));
}
