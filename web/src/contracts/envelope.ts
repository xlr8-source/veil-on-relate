// TS shape of contracts/envelope.schema.json (ubograph-envelope/1): what every tool returns.
// Types only: the schema is checked by the tests; the digested part holds integers and strings only.
import type { JsonObject } from './common';

export const ENVELOPE_FORMAT = 'ubograph-envelope/1';
export const ERROR_CODES = ['bad_args', 'not_found', 'cap_hit', 'engine', 'refused'] as const;

export type EvidenceNode =
  | { id: string; label: 'Company'; name: string; number: string; status: string }
  | { id: string; label: 'Entity'; kind: 'corporate' | 'legal'; name: string | null; country: string | null;
      country_class: 'uk' | 'cd_ot' | 'foreign' | 'unknown'; reg_number: string | null }
  | { id: string; label: 'Person'; display: string; kind: 'individual' | 'protected' | 'beneficial_owner' | 'officer' };

export type EvidenceEdge =
  | { id: string; type: 'CONTROLS'; src: string; dst: string; strength: number }
  | { id: string; type: 'OFFICER_OF'; src: string; dst: string; role_class: 'director' | 'secretary' | 'llp_member' | 'manager' | 'other'; nominee: boolean }
  | { id: string; type: 'MAYBE_SAME'; src: string; dst: string; score: number; basis: 'number' | 'name_trigram' };

export interface Envelope {
  schema: typeof ENVELOPE_FORMAT;
  tool: string;
  args: JsonObject;
  ok: boolean;
  data: JsonObject;
  evidence: { nodes: EvidenceNode[]; edges: EvidenceEdge[] };
  truncated: boolean;
  cypher: { name: string; text: string; params: JsonObject }[];
  elapsed_ms: number;
  error: { code: (typeof ERROR_CODES)[number]; message: string } | null;
}
