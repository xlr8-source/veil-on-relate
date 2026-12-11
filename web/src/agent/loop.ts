// The agent loop in the tab (design sec 1 and sec 3 loop.ts). One question: normalise it, send the conversation to the door one turn at
// a time, run each tool_use on the page's engine in block order, send the rendered results back, and stop on an answer, a rule or an error.
// An end_turn with text can answer a data question only after a tool completed a Relate query. A text-only greeting uses fixed copy.
// End_turn with no text, max_tokens or any other stop is no_answer; the last allowed turn without an answer is turn_limit.
import uiText from '../../../contracts/ui_text.json';
import type { RelateEngine, RelateResult } from '../relate/engine';
import {
  ALLOWANCE, ARM, TURN_FORMAT, agentErrorIsHard, hashes,
  type AgentErrorCode, type ContentBlock, type Message, type ToolResultBlock, type TurnClient, type TurnResponse,
} from './contract';
import { questionResult } from './defaultView';
import { controlClaim, falseNoControl, judgeExistence, judgeFollowUp, judgeKnows, judgeQueryFigure } from './judge.mjs';
import { leaksInstructions } from './leak';
import { identityExamples, identityLang, identityView, scopeView, type IdentityLang } from './identity';
import { QuestionError, isGreeting, normalizeQuestion } from './question';
import { profileCompany, profileView, runProfile } from './profile';
import { bindPresent, evidenceView, fallbackView, rowsOf } from './present';
import { renderForModel } from './render';
import { toRows } from './rows';
import type { Session } from './session';
import { isScopeAnswer, scopeMayShow } from './scope';
import { GREETING } from './strings';
import { newTier2Budget, runTool, type ToolRun } from './tools';
import { TOOL_DEFS, checkArgs } from './toolSchema';
import type { BoundView } from './viewParts';

/**
 * `held`: the model's words failed a judge, so `text` and `view` are the page's own default view of the rows (runQuestion).
 * `profile`: a broad question, answered by the page's own company profile of what the model found (profile.ts); no model words, so no judge holds it back.
 * `identity`: "who are you / what can you do" (identity.ts): the page's own introduction in that language and `examples`, three questions from the open file; no model words.
 */
export type Outcome =
  | { kind: 'answered'; text: string; results: RelateResult[]; tools: ToolRun[]; spent_micro: number; turns: number; view?: BoundView; held?: true; profile?: true; identity?: IdentityLang; examples?: string[] }
  | { kind: 'failed'; code: AgentErrorCode; hard: boolean; retryAfter?: number };
type Answered = Extract<Outcome, { kind: 'answered' }>;

/** `session` keeps the last answered question for the `recall_previous` tool (session.ts); without one that tool says there is none. */
export interface RunOptions { firstProof?: () => Promise<string | null>; engine: RelateEngine; client: TurnClient; maxTurns?: number; signal?: AbortSignal; session?: Session }

const failed = (code: AgentErrorCode, retryAfter?: number): Outcome =>
  retryAfter === undefined ? { kind: 'failed', code, hard: agentErrorIsHard(code) } : { kind: 'failed', code, hard: agentErrorIsHard(code), retryAfter };

const resultsOf = (tools: ToolRun[]): RelateResult[] => tools.flatMap((r) => (r.ok && r.result ? [r.result] : []));

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function isBlock(b: unknown): b is ContentBlock {
  if (!isObj(b)) return false;
  if (b.type === 'text') return typeof b.text === 'string';
  return b.type === 'tool_use' && typeof b.id === 'string' && b.id !== '' && typeof b.name === 'string';
}

/** The turn body as the contract says, or null. The client checks it too; the loop does not trust it to. */
function checkTurn(t: unknown): TurnResponse | null {
  if (!isObj(t) || !Array.isArray(t.content) || !t.content.every(isBlock)) return null;
  if (typeof t.stop_reason !== 'string' || typeof t.sig !== 'string' || !Number.isSafeInteger(t.spent_micro) || (t.spent_micro as number) < 0) return null;
  return t as unknown as TurnResponse;
}

const NO_CONTROL = (uiText as unknown as { control: { none: string } }).control.none;

/** Why the shared judges (judge.mjs, the one file the e2e judge lib re-exports) hold back this answer's words, or null when none does. */
function judged(question: string, out: Answered, prior: readonly RelateResult[]): string | null {
  const stats = out.view?.blocks.flatMap((b) => b.k === 'stat' ? [b.text, b.label] : []) ?? [];
  const text = [out.text, out.view?.more ?? '', ...stats].join('\n');
  const rows = out.tools.map((t) => t.result);
  const controlled = out.tools.some((t) => t.name === 'owners_of' && t.control !== undefined && t.control !== NO_CONTROL);
  if (leaksInstructions(text)) return 'leak';
  return judgeKnows({ text }) ?? judgeExistence({ text, rows, prior })
    ?? judgeFollowUp({ question, text, prior }) ?? controlClaim(text) ?? falseNoControl(text, controlled) ?? judgeQueryFigure({ text, rows: out.results });
}

/**
 * One question, then the page's checks on what it would show (B7). A judged answer is replaced by the page's default view of its rows, marked
 * `held` so the card says so (design sec 2.5); with no ok result, the page's notice. The scope line is never shown twice in a row (scope.ts).
 */
export async function runQuestion(q: string, opts: RunOptions): Promise<Outcome> {
  let question: string;
  try {
    question = normalizeQuestion(q);
  } catch (e) {
    if (e instanceof QuestionError) return failed('bad_question');
    throw e;
  }
  const prior = opts.session?.previous()?.results ?? [];
  // the visitor's words as typed (the loop's `question` is lower case), for the next questions the page offers: a click asks them as if typed
  const asked = q.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const out = await runTurns(question, opts);
  if (out.kind !== 'answered') return out;
  let shown: Answered = out;
  if (!out.profile && !out.identity && judged(q, out, prior) !== null) {
    const view = evidenceView(out.tools, opts.engine, asked);
    if (!view) return failed('relate_required');
    shown = { ...out, text: view.lead, view, held: true };
  } else if (!out.view && /\bin (?:plain )?text\b|\bin prose\b/i.test(question)) {
    const view = fallbackView(out.tools, opts.engine);
    if (view) shown = { ...out, view: { ...view, lead: out.text } };
  } else if (!out.view && out.tools.some((t) => t.ok)) {
    // type 10: a name that finds nothing has the page's own view, with the visitor's question swapped to each near name; with no near name the model's answer stands
    const typo = fallbackView(out.tools, opts.engine, asked);
    if (typo?.blocks.some((b) => b.k === 'next')) shown = { ...out, text: typo.lead, view: typo };
  }
  if (!scopeMayShow(opts.session, isScopeAnswer(shown.text, shown.tools))) return failed('relate_required');
  if (shown.results.length > 0) opts.session?.remember(question, shown.results);
  return shown;
}

async function runTurns(question: string, opts: RunOptions): Promise<Outcome> {
  const { engine, client, signal } = opts;
  const maxTurns = Math.max(1, Math.min(opts.maxTurns ?? ALLOWANCE.max_turns, ALLOWANCE.max_turns));
  const { prompt_version, tool_schema } = await hashes();
  const messages: Message[] = [{ role: 'user', content: [{ type: 'text', text: question }] }];
  const tools: ToolRun[] = [];
  const tier2 = newTier2Budget(); // read_cypher: 3 calls, off after 2 refusals, per question
  let presentRefused = 0;
  let resultNumber = 0;
  let sig: string | null = null;
  let spent = 0;

  const refusedCard = (turns: number): Outcome => {
    const view = evidenceView(tools, engine, question);
    if (!view) return failed('no_answer');
    return { kind: 'answered', text: view.lead, results: resultsOf(tools), tools, spent_micro: spent, turns, view };
  };

  for (let n = 1; n <= maxTurns; n++) {
    if (signal?.aborted) return failed('aborted');
    let human: string | null = null;
    if (n === 1 && opts.firstProof) {
      try { human = await opts.firstProof(); } catch { return failed('verification_failed'); }
      if (typeof human !== 'string' || !human.trim() || human.length > 2048) return failed('verification_failed');
    }
    let reply: unknown;
    try {
      reply = await client.turn({ format: TURN_FORMAT, arm: ARM, prompt_version, tool_schema, messages, sig, spent_micro: spent, human }, signal);
    } catch {
      return failed('unreachable');
    }
    if (!isObj(reply)) return failed('bad_response');
    if (reply.ok !== true) {
      const code = typeof reply.code === 'string' ? (reply.code as AgentErrorCode) : 'bad_response';
      return failed(code, typeof reply.retryAfter === 'number' ? reply.retryAfter : undefined);
    }
    const t = checkTurn(reply.turn);
    if (!t) return failed('bad_response');
    sig = t.sig;
    spent = t.spent_micro;
    messages.push({ role: 'assistant', content: t.content });
    const uses = t.content.filter((b) => b.type === 'tool_use');

    if (t.stop_reason === 'end_turn') {
      if (presentRefused > 0) return refusedCard(n);
      const text = t.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (text === '') return failed('no_answer');
      if (!tools.some((r) => r.ranRelate)) {
        if (tools.length === 0 && isGreeting(question)) {
          return { kind: 'answered', text: GREETING, results: [], tools, spent_micro: spent, turns: n };
        }
        // OWNER-1040: the model routed "who are you / what can you do" with its marker: the page's own introduction and three questions from the open file
        const lang = identityLang(text, tools);
        if (lang) {
          const examples = await identityExamples(engine, lang), view = identityView(lang, examples);
          return { kind: 'answered', text: view.lead, identity: lang, examples, view, results: [], tools, spent_micro: spent, turns: n };
        }
        // design sec 6: an off-topic or unsafe question gets the page's fixed scope line, never the model's words, once (runQuestion); its chips are the same three examples
        if (isScopeAnswer(text, tools)) {
          const view = scopeView(await identityExamples(engine, 'en'));
          return { kind: 'answered', text: view.lead, view, results: [], tools, spent_micro: spent, turns: n };
        }
        return failed('relate_required');
      }
      const results = resultsOf(tools);
      return { kind: 'answered', text, results, tools, spent_micro: spent, turns: n };
    }
    if (t.stop_reason !== 'tool_use' || uses.length === 0) return presentRefused > 0 ? refusedCard(n) : failed('no_answer');
    // `present` ends the question (AI-BRAIN-DESIGN sec 1): a spec that binds is the answer and no further turn is spent. A refused one gets its
    // reason back once; a second refusal, or one on the last turn, shows verified evidence for the subject when available.
    const lastTurn = n === maxTurns;
    if (lastTurn && !uses.some((u) => u.name === 'present' || u.name === 'company_profile')) break;
    const out: ToolResultBlock[] = [];
    for (const u of uses) {
      if (signal?.aborted) return failed('aborted');
      if (u.name === 'present') {
        // nothing read yet: refused like an end_turn with no run (FIX-INT-AIB F2), so a lead with no slot never stands alone
        if (!tools.some((r) => r.ok)) return failed('relate_required');
        const input = isObj(u.input) ? u.input : {};
        const bound = bindPresent(input.spec, tools, engine, question);
        if (bound.ok) {
          return { kind: 'answered', text: bound.view.lead, results: resultsOf(tools), tools, spent_micro: spent, turns: n, view: bound.view };
        }
        presentRefused++;
        if (presentRefused >= 2 || lastTurn) return refusedCard(n);
        const subject = questionResult(rowsOf(tools), question);
        const retry = subject ? ` Retry with {"v":1,"saved":"${subject.id}"} to draw verified results for the named subject.` : '';
        out.push({ type: 'tool_result', tool_use_id: u.id, content: renderForModel({ name: 'present', ok: false, result: null, error: { code: 'refused', message: bound.reason + retry } }) });
        continue;
      }
      if (u.name === 'company_profile') {
        // OWNER-1039: the profile card as a tool, so any wording of "everything / KYB check / red flags for X" gets it. It ends the answer like `present`; the page runs the
        // fixed set and writes every word, so no model words reach the card. A company with nothing readable goes back to the model as an error.
        const args = checkArgs(TOOL_DEFS.get('company_profile')!, u.input);
        // The set runs on a copy: a profile that cannot be drawn leaves none of its runs among the results the model was told about (Opus review RISK-5), so a later `present` never numbers them.
        const set = [...tools];
        const view = typeof args === 'string' ? null : (await runProfile(engine, set, String(args.id)), profileView(set, engine, args.focus === 'flags' ? 'flags' : 'overview'));
        if (signal?.aborted) return failed('aborted');
        if (view) return { kind: 'answered', text: view.lead, results: resultsOf(set), tools: set, spent_micro: spent, turns: n, view, profile: true };
        const error = typeof args === 'string' ? { code: 'bad_args', message: args } : { code: 'not_found', message: 'Nothing could be read for this company; answer with the other tools.' };
        out.push({ type: 'tool_result', tool_use_id: u.id, content: renderForModel({ name: 'company_profile', ok: false, result: null, error }) });
        continue;
      }
      if (lastTurn) continue;
      const r = await runTool(engine, u.name, u.input, tier2, opts.session);
      tools.push(r);
      const table = r.ok && r.result ? toRows(r, `r${++resultNumber}`) : undefined;
      out.push({ type: 'tool_result', tool_use_id: u.id, content: renderForModel(r, table) });
    }
    // a broad question ("tell me everything about X") that has found the one company it names is answered by the page's profile of it, in this turn (profile.ts)
    const company = lastTurn ? null : profileCompany(question, tools, engine);
    if (company !== null) {
      const set = [...tools];
      await runProfile(engine, set, company);
      const view = profileView(set, engine);
      if (signal?.aborted) return failed('aborted');
      if (view) return { kind: 'answered', text: view.lead, results: resultsOf(set), tools: set, spent_micro: spent, turns: n, view, profile: true };
    }
    messages.push({ role: 'user', content: out });
  }
  return presentRefused > 0 ? refusedCard(maxTurns) : failed('turn_limit');
}
