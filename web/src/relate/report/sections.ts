import type { CompanyQueryId, NodeQueryId } from '../../analytics/types';
import { layersWord } from '../templates';
import { MAX_DEPTH } from '../walk';
import type { SubjectKind } from './subject';

export interface SectionSpec {
  id: string;
  title: string;
  empty?: string;
  query?: CompanyQueryId | NodeQueryId;
  template?: 'owners' | 'loops' | 'outside' | 'group' | 'path';
}

// The owners read stops at the Layers chosen, so "ultimate" is said only of a chain that is seen to end (TRACE-DEPTH-WORDING).
/** A result in which every chain ends with nobody above its top. */
export const OWNERS_ULTIMATE = 'Ultimate owner chains';
/** A result in which at least one chain stopped at the limit with owners of its own beyond it. */
export const ownersCutTitle = (depth: number): string => `Owner found within ${layersWord(depth)}`;
export const ownersEmpty = (depth: number): string => `No owner found within ${layersWord(depth)}.`;

export const COMPANY: readonly SectionSpec[] = [
  { id: 'C1', title: 'Facts', query: 'company_facts' },
  { id: 'C2', title: 'Control, one sentence', empty: 'No single person or company holds control in this data.' },
  { id: 'C3', title: 'Direct holders', query: 'holders', empty: 'No holder recorded.' },
  { id: 'C4', title: 'Owner chains', template: 'owners' },
  { id: 'C5', title: 'Officers', query: 'officers_of', empty: 'No officers in this data.' },
  { id: 'C6', title: 'Loops', template: 'loops', empty: `No ownership loop found within ${layersWord(MAX_DEPTH)}.` },
  { id: 'C7', title: 'Owners outside the UK', template: 'outside', empty: `No owner outside the UK found within ${layersWord(MAX_DEPTH)}.` },
  { id: 'C8', title: 'Group', template: 'group', empty: 'No other companies are linked through company holdings.' },
  { id: 'C9', title: 'Sister companies via any owner', query: 'siblings', empty: 'Its owners hold no other company.' },
  { id: 'C10', title: 'Shared officers', query: 'co_officed', empty: 'Its officers serve no other company.' },
  { id: 'C11', title: 'Link to another company', template: 'path', empty: `No ownership path within ${MAX_DEPTH} layers.` },
  { id: 'C12', title: 'Similar names', query: 'similar_names', empty: 'No close name.' },
  { id: 'C13', title: 'Signals', empty: 'Nothing to note.' },
];

export function sectionsFor(kind: SubjectKind, person: boolean): readonly SectionSpec[] {
  switch (kind) {
    case 'company': return COMPANY;
    case 'person': return [
      { id: 'P1', title: 'Person' },
      { id: 'P2', title: 'Holds directly', query: 'holds_person' },
      { id: 'P3', title: 'Controls through chains', query: 'controls_down_person' },
      { id: 'P4', title: 'Officer roles', query: 'roles_of_person' },
      { id: 'P5', title: 'Shares companies with', query: 'shares_with_person' },
      { id: 'P6', title: 'Rank among owners' },
    ];
    case 'holding': return [
      { id: 'H1', title: 'Holding facts', query: 'entity_facts' },
      { id: 'H2', title: 'Holds directly', query: 'holds_entity' },
      { id: 'H3', title: 'Controls through chains', query: 'controls_down_entity' },
      { id: 'H4', title: 'Who holds it', query: 'holders_up_entity' },
      { id: 'H5', title: 'Officer roles', query: 'roles_of_entity' },
      { id: 'H6', title: 'Holders in the same country', query: 'country_peers' },
    ];
    case 'officer': return [
      { id: 'O1', title: 'Companies served', query: person ? 'roles_of_person' : 'roles_of_entity' },
      { id: 'O2', title: 'Ownership patterns at companies served' },
      { id: 'O3', title: 'Co-officers', query: person ? 'co_officers_person' : 'co_officers_entity' },
      { id: 'O4', title: 'Rank among officers' },
      { id: 'O5', title: 'Holdings', query: person ? 'holds_person' : 'holds_entity' },
    ];
    case 'agent': return [
      { id: 'A1', title: 'Companies held', query: 'holds_person' },
      { id: 'A2', title: 'Control band mix' },
      { id: 'A3', title: 'Status and sector mix', query: 'held_facts' },
      { id: 'A4', title: 'Why this person is unranked' },
      { id: 'A5', title: 'Co-owners', query: 'shares_with_person' },
    ];
  }
}
