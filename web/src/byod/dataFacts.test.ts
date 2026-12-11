// OWNER-963 (owner #963): the "?" button next to Save case shows the facts of the data that is loaded: the file name, companies, people, entities, control links, and how
// long Relate took to count them. dataFacts() works those out from what the page already holds; these are its rules, without a page.
import { describe, expect, it } from 'vitest';
import { dataFacts } from './dataFacts';

const FLAT = { Company: 5003, Person: 4003, Entity: 603, CONTROLS: 4864, OFFICER_OF: 1126, MAYBE_SAME: 45 };
const chips = (company: number, person: number, entity: number) => [
  { label: 'Company', word: 'Companies', count: company }, { label: 'Person', word: 'People', count: person }, { label: 'Entity', word: 'Entities', count: entity },
];

describe('dataFacts', () => {
  it('the demo, before Relate counted it in the tab: the snapshot counts, no read time, the fictional mark and the demo file name', () => {
    expect(dataFacts({ name: 'relate-demo.rl', demo: true, counts: FLAT, relate: null })).toEqual({
      name: 'relate-demo.rl', fictional: true, companies: 5003, people: 4003, entities: 603, links: 4864, ms: null,
    });
  });

  it('once Relate counted the store in this tab: its own figures and its own time win over the snapshot', () => {
    const f = dataFacts({ name: 'relate-demo.rl', demo: true, counts: FLAT, relate: { chips: chips(5004, 4004, 604), links: 4865, ms: 30.4 } });
    expect(f).toMatchObject({ companies: 5004, people: 4004, entities: 604, links: 4865, ms: 30.4 });
  });

  it('a file the visitor opened: its own name and counts, never the fictional mark', () => {
    const f = dataFacts({ name: 'mine.rl', demo: false, counts: { Company: 34, Person: 10, CONTROLS: 34 }, relate: null });
    expect(f).toEqual({ name: 'mine.rl', fictional: false, companies: 34, people: 10, entities: 0, links: 34, ms: null });
  });

  it('a label the store does not hold is a true zero; a store not known yet is null, never a made-up zero', () => {
    expect(dataFacts({ name: 'f.rl', demo: false, counts: { Company: 1 }, relate: null })).toMatchObject({ companies: 1, people: 0, entities: 0, links: 0 });
    expect(dataFacts({ name: 'f.rl', demo: false, counts: undefined, relate: null })).toMatchObject({ companies: null, people: null, entities: null, links: null, ms: null });
    expect(dataFacts({ name: 'f.rl', demo: false, counts: undefined, relate: { chips: chips(7, 0, 0).slice(0, 1), links: 2, ms: 5 } })).toMatchObject({ companies: 7, people: 0, entities: 0, links: 2, ms: 5 });
  });

  it('a file name goes through as it is (the page cuts it for display and keeps the full name as a title)', () => {
    const name = `${'a'.repeat(60)}.rl`;
    expect(dataFacts({ name, demo: false, counts: FLAT, relate: null }).name).toBe(name);
  });
});
