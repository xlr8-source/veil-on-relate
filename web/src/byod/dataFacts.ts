// The facts of the data that is loaded, for the "?" button next to Save case (OWNER-963, owner #963): the file's name, how many companies, people, entities and control
// links it holds, and how long Relate took to count them in this tab. Pure: the page hands in what it already knows. The figures are Relate's own once Relate counted the store
// in this tab (useStoreCounts), the store's counts before that (Health: the demo snapshot's, or the open file's own); the time only ever comes from Relate.
import type { CountChip } from '../pages/explore/labelCounts';

export interface DataFacts {
  /** The file the data comes from, as it is: the demo's file name, or the name of the file the visitor opened. The page cuts it for display. */
  name: string;
  /** The shipped demo, whose companies and people are invented: the only data that says "Fictional data". */
  fictional: boolean;
  /** null: not known yet (the store's counts have not arrived). A label the store does not hold is a true 0. */
  companies: number | null;
  people: number | null;
  entities: number | null;
  /** Control links (CONTROLS). */
  links: number | null;
  /** Relate's engine time for the counts, in ms; null until Relate counted this store in this tab. */
  ms: number | null;
}

export interface DataFactsInput {
  name: string;
  demo: boolean;
  /** Health's counts for the store on screen (label and relationship names to counts); undefined until Health has answered. */
  counts: Readonly<Record<string, number>> | undefined;
  /** What Relate counted in this tab (useStoreCounts), once it has. */
  relate: { chips: readonly CountChip[]; links: number; ms: number } | null;
}

export function dataFacts({ name, demo, counts, relate }: DataFactsInput): DataFacts {
  const label = (chip: string, key: string): number | null => (relate ? relate.chips.find((c) => c.label === chip)?.count ?? 0 : counts ? counts[key] ?? 0 : null);
  return {
    name,
    fictional: demo,
    companies: label('Company', 'Company'),
    people: label('Person', 'Person'),
    entities: label('Entity', 'Entity'),
    links: relate ? relate.links : counts ? counts['CONTROLS'] ?? 0 : null,
    ms: relate ? relate.ms : null,
  };
}
