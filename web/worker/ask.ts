// The step 3 runner (STEP3 S3, design sec 3 ask.ts, sec 9): asks a door a list of questions the way the tab will, and writes one JSON
// line per question. It reads the door's health first and asks only when ok is true and the door's hashes equal this build's; otherwise
// it writes one line with the code and exits 1. Each question is one runQuestion (the tab's loop) over createPageEngine on the given
// GraphData, through the small HTTP TurnClient (turnClient.ts). This runner can inspect the protocol and costs, but its page engine cannot
// verify a data answer with Relate. A step is sent once, and a failed question is never asked again (N10).
// --max-micro (default 2,000,000 micro-USD) is a true maximum (S3 review SHOULD-2): a question is asked only while the spend counted so far
// plus the most one question can cost (WORST_QUESTION_MICRO) still fits under it, so the count never passes it. The count is the door's
// spend for each question plus, for a question that ended on a code after which the door may have charged its last turn without saying so,
// that turn's reservation, which its line shows as unseen_micro (SHOULD-1). A run that asks every question ends with a done line holding
// everything counted. It never sees the key (the door holds it) and prints counts and codes only; the answers go to the JSONL only.
// One run and one door process count alone: a second run starts from 0, and the Console's spend limit is the guard across runs.
// Run: node web/worker/run.mjs web/worker/ask.ts <door-url> <graph.json> <questions.txt> <out.jsonl> [--max-micro N]
// Exit: 0 every question asked, 1 health said no, 2 bad arguments or files, 3 stopped at --max-micro.
import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';
import { HEALTH_FORMAT, hashes } from '../src/agent/contract';
import { runQuestion, type Outcome } from '../src/agent/loop';
import type { GraphData } from '../src/backend/types';
import type { RelateEngine } from '../src/relate/engine';
import { createPageEngine } from '../src/relate/pageEngine';
import { httpTurnClient, worstQuestionMicro } from './turnClient';

export const DEFAULT_MAX_MICRO = 2_000_000;
/** The most one question can cost (turnClient.ts worstQuestionMicro): a question is asked only while this still fits under --max-micro. */
export const WORST_QUESTION_MICRO = worstQuestionMicro();
export const HEALTH_TIMEOUT_MS = 10_000;
const USAGE = 'usage: node web/worker/run.mjs web/worker/ask.ts <door-url> <graph.json> <questions.txt> <out.jsonl> [--max-micro N]';
/** A health code the line may carry: lower case and short, so a door can never write its own text into the JSONL. */
const HEALTH_CODE = /^[a-z][a-z_]{0,31}$/;
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

/**
 * One JSONL line. kind 'question': one per question asked (code 'answered' or the failure code; answer null after any failure; turns =
 * door requests sent; spent_micro = the door's count as it last reported it; unseen_micro = the reservation of a last turn the door may
 * have charged without saying so, 0 after an answer or a refusal). 'health': the door said no, nothing was asked. 'stop': the next
 * question's worst case no longer fits under --max-micro. 'done': every question was asked. On stop and done, spent_micro is everything
 * counted (every question's spent_micro and unseen_micro) and unseen_micro is 0.
 */
export interface Line {
  kind: 'question' | 'health' | 'stop' | 'done'; question: string | null; answer: string | null; turns: number; spent_micro: number; unseen_micro: number;
  ms: number; code: string;
}

/** The line as JSON on one line: JSON.stringify escapes CR and LF; U+2028 and U+2029 are escaped too, so no reader splits it in two. */
export function jsonLine(l: Line): string {
  return JSON.stringify(l).split(LS).join('\\u2028').split(PS).join('\\u2029');
}

export interface Args { door: string; graph: string; questions: string; out: string; maxMicro: number }

/** The four positional arguments and --max-micro N (or --max-micro=N, a whole number of micro-USD); anything else is null (usage). */
export function parseArgs(argv: string[]): Args | null {
  const pos: string[] = [];
  let maxMicro = DEFAULT_MAX_MICRO;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    let v: string | undefined;
    if (a === '--max-micro') v = argv[++i];
    else if (a.startsWith('--max-micro=')) v = a.slice('--max-micro='.length);
    else if (a.startsWith('--')) return null;
    else { pos.push(a); continue; }
    if (v === undefined || !/^\d{1,15}$/.test(v)) return null;
    maxMicro = Number(v);
  }
  if (pos.length !== 4) return null;
  const [door, graph, questions, out] = pos as [string, string, string, string];
  if (!/^https?:\/\/[^/\s]+/.test(door)) return null;
  return { door: door.replace(/\/+$/, ''), graph, questions, out, maxMicro };
}

/**
 * GET {door}/v1/health, read as the page reads it (S2d "What the page must read"): ok only for a 200 contract body with ok === true and
 * this build's prompt_version and tool_schema. Otherwise the code: the door's own (ok false), stale_client (other hashes), bad_response
 * (not the contract, or not a 200) or unreachable (no answer).
 */
export async function readHealth(door: string, f: typeof fetch = (input, init) => fetch(input, init)): Promise<{ ok: true } | { ok: false; code: string }> {
  let status: number;
  let text: string;
  try {
    const res = await f(`${door}/v1/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    status = res.status;
    text = await res.text();
  } catch {
    return { ok: false, code: 'unreachable' };
  }
  let b: Record<string, unknown>;
  try {
    const x = JSON.parse(text) as unknown;
    if (typeof x !== 'object' || x === null || Array.isArray(x)) return { ok: false, code: 'bad_response' };
    b = x as Record<string, unknown>;
  } catch {
    return { ok: false, code: 'bad_response' };
  }
  if (status !== 200 || b.format !== HEALTH_FORMAT) return { ok: false, code: 'bad_response' };
  if (b.ok !== true) return { ok: false, code: b.ok === false && typeof b.code === 'string' && HEALTH_CODE.test(b.code) ? b.code : 'bad_response' };
  const h = await hashes();
  if (b.prompt_version !== h.prompt_version || b.tool_schema !== h.tool_schema) return { ok: false, code: 'stale_client' };
  return { ok: true };
}

export interface AskOptions { engine: RelateEngine; door: string; fetch?: typeof fetch; now?: () => number; timeoutMs?: number }

/**
 * One question: one runQuestion through a new HTTP TurnClient, never repeated. The line, the loop's outcome (code and hard flag) and
 * `unseen`: the reservation of a last turn the door may have charged without saying so (0 after an answer or a refusal).
 */
export async function askQuestion(question: string, o: AskOptions): Promise<{ line: Line; outcome: Outcome; unseen: number }> {
  const now = o.now ?? (() => performance.now());
  const client = httpTurnClient(o.door, { fetch: o.fetch, timeoutMs: o.timeoutMs });
  const t0 = now();
  const outcome = await runQuestion(question, { engine: o.engine, client });
  const ms = Math.max(0, Math.round(now() - t0));
  if (outcome.kind === 'answered') {
    return { line: { kind: 'question', question, answer: outcome.text, turns: client.sent, spent_micro: outcome.spent_micro, unseen_micro: 0, ms, code: 'answered' }, outcome, unseen: 0 };
  }
  return { line: { kind: 'question', question, answer: null, turns: client.sent, spent_micro: client.spent, unseen_micro: client.unseen, ms, code: outcome.code }, outcome, unseen: client.unseen };
}

/** GraphData from a JSON file: nodes and edges lists (layout optional). Throws on anything else. */
function readGraph(path: string): GraphData {
  const g = JSON.parse(readFileSync(path, 'utf8')) as Partial<GraphData> | null;
  if (typeof g !== 'object' || g === null || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error('not GraphData');
  return { nodes: g.nodes, edges: g.edges, layout: typeof g.layout === 'object' && g.layout !== null ? g.layout : {} };
}

/** One question per line; blank lines skipped, each line trimmed. */
const readQuestions = (path: string): string[] => readFileSync(path, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');

export interface AskIO { fetch?: typeof fetch; out?: (line: string) => void; err?: (line: string) => void; now?: () => number }

export async function main(argv: string[], io: AskIO = {}): Promise<number> {
  const out = io.out ?? ((s: string) => { process.stdout.write(`${s}\n`); });
  const err = io.err ?? ((s: string) => { process.stderr.write(`${s}\n`); });
  const f = io.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const now = io.now ?? (() => performance.now());
  const args = parseArgs(argv);
  if (args === null) { err(USAGE); return 2; }
  let graph: GraphData;
  let questions: string[];
  try { graph = readGraph(args.graph); } catch { err(`ask: ${args.graph} is not a readable GraphData JSON file`); return 2; }
  try { questions = readQuestions(args.questions); } catch { err(`ask: cannot read ${args.questions}`); return 2; }
  if (questions.length === 0) { err(`ask: ${args.questions} holds no question`); return 2; }
  let fd: number;
  try { fd = openSync(args.out, 'wx'); } catch { err(`ask: ${args.out} exists or cannot be made (an out file is never overwritten)`); return 2; }
  const write = (l: Line): void => { writeSync(fd, `${jsonLine(l)}\n`); };   // each line as its question ends
  try {
    const t0 = now();
    const health = await readHealth(args.door, f);
    if (!health.ok) {
      write({ kind: 'health', question: null, answer: null, turns: 0, spent_micro: 0, unseen_micro: 0, ms: Math.max(0, Math.round(now() - t0)), code: health.code });
      out(`ask: health ${health.code}, nothing asked`);
      return 1;
    }
    const engine = createPageEngine(graph);
    let counted = 0;
    for (const [i, q] of questions.entries()) {
      if (counted + WORST_QUESTION_MICRO > args.maxMicro) {                // a true maximum: the next question could pass it
        write({ kind: 'stop', question: null, answer: null, turns: 0, spent_micro: counted, unseen_micro: 0, ms: 0, code: 'max_micro' });
        out(`ask: stopped before question ${i + 1} of ${questions.length}: ${counted} micro-USD counted, --max-micro ${args.maxMicro}, one question may cost ${WORST_QUESTION_MICRO}`);
        return 3;
      }
      const r = await askQuestion(q, { engine, door: args.door, fetch: f, now });
      write(r.line);
      counted += r.line.spent_micro + r.unseen;
      out(`ask: ${i + 1}/${questions.length} ${r.line.code} turns ${r.line.turns} spent_micro ${r.line.spent_micro} ms ${r.line.ms}`);
    }
    write({ kind: 'done', question: null, answer: null, turns: 0, spent_micro: counted, unseen_micro: 0, ms: Math.max(0, Math.round(now() - t0)), code: 'done' });
    out(`ask: done, ${questions.length} asked, ${counted} micro-USD counted`);
    return 0;
  } finally {
    closeSync(fd);
  }
}
