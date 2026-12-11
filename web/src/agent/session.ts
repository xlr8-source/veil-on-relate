// What the page remembers between two questions (AI-BRAIN B3a, design sec 1): the last question's text and the answers it read. The door takes one
// question with no history, so a follow-up such as "it" or "be more general" gets its context only from the `recall_previous` tool, which
// reads this. One question is kept (the last one that was answered); a new one replaces it. Nothing is stored beyond the page's own memory.
import uiText from '../../../contracts/ui_text.json';
import type { RelateResult } from '../relate/engine';
import { noticePayload, uiPayload } from '../relate/pageEngine';

export interface Previous { question: string; results: readonly RelateResult[] }
export interface Session {
  /** Keep this answered question and what its tools read, in place of the one before. */
  remember(question: string, results: readonly RelateResult[]): void;
  previous(): Previous | null;
}

export function createSession(): Session {
  let last: Previous | null = null;
  return {
    remember(question, results) {
      const fresh = results.filter((r) => r.template !== 'recall_previous');
      last = { question, results: fresh.length ? fresh : (last?.results ?? []) };
    },
    previous: () => last,
  };
}

export function previousSubjects(session?: Session): string[] {
  const ids = (session?.previous()?.results ?? []).flatMap(({ args }) => {
    const id = args.company ?? args.id;
    return typeof id === 'string' ? [id] : [];
  });
  return [...new Set(ids)];
}

export interface ContextOfficer { id: string; company: string; role?: string; appointed?: string }

export function previousOfficers(session: Session | undefined, matches: ReadonlySet<string>): ContextOfficer[] {
  const related: ContextOfficer[] = [];
  for (const { template, args, ui } of session?.previous()?.results ?? []) {
    if (template !== 'company_view' || typeof args.id !== 'string') continue;
    for (const c of ui.components) {
      if (c.kind !== 'table') continue;
      for (const { node, cells } of c.rows) {
        if (!node || !matches.has(node) || cells.link !== uiText.agent.whole.link.officer_of) continue;
        related.push({
          id: node, company: args.id,
          ...(typeof cells.role === 'string' ? { role: cells.role } : {}),
          ...(typeof cells.appointed === 'string' ? { appointed: cells.appointed } : {}),
        });
      }
    }
  }
  return related;
}

/** The most tables and chains one recall carries (a ui payload holds at most 8 components). */
const RECALL_MAX = 8;
export const RECALL_NONE = 'There is no earlier question in this session.';

/**
 * The result of `recall_previous`: the earlier question in the scope sentence, and every table and chain its tools read, in order. The page ran
 * no query for it (ranBy page, no time), so it never counts as a Relate query: the rows are the earlier answer's own.
 */
export function recallPrevious(session: Session | undefined): RelateResult & { total: number; scope: string } {
  const prev = session?.previous() ?? null;
  const parts = (prev?.results ?? []).flatMap((r) => r.ui.components).filter((c) => c.kind === 'table' || c.kind === 'chain_card').slice(0, RECALL_MAX);
  const components = parts.map((c, i) => ({ ...c, key: `c${i}` }));
  const none = prev === null || components.length === 0;
  const ui = none
    ? noticePayload('recall_previous', 'info', 'no_rows', RECALL_NONE)
    : uiPayload('recall_previous', null, components, { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
  const rows = components.reduce((n, c) => n + (c.kind === 'table' ? c.rows.length : 1), 0);
  const scope = prev === null ? RECALL_NONE : `The earlier question was: ${prev.question}`;
  return { template: 'recall_previous', args: {}, ui, ranBy: 'page', ms: null, total: none ? 0 : rows, scope };
}
