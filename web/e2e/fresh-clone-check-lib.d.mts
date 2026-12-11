export const FRESH_CLONE_STEPS: string[];
export const README_START: string;
export const README_END: string;
export const RESERVED_PORTS: number[];
export const BLOCKED_NAMES: string[];
export function parseFreshCloneSteps(readme: string): string[];
export function isServeStep(cmd: string): boolean;
export function serveOnPort(cmd: string, port: number): string;
export function cdTarget(cmd: string): string | null;
export function envExampleNames(text: string): string[];
export function cleanEnv(o: { path: string; home: string; dataDir: string; tmp: string; npmCache: string; exampleNames?: string[] }): { env: Record<string, string>; leaks: string[] };
export interface GateRoute { id: string; path: string }
export function routesFromSource(text: string): GateRoute[];
export function hashFor(route: GateRoute, samples: Record<string, string>): string;
export function routeOf(hash: string, routes: GateRoute[]): string;
export function visitKey(hash: string, routes: GateRoute[]): string;
export function summary(o: { failures: string[]; pages: number; questions: number }): { lines: string[]; code: 0 | 1 };
export function oneLine(s: unknown): string;
export function runName(sha: string, now?: Date): string;
export const NODE_FLOOR: string;
export const STEP_TIMEOUT_MS: number;
export const GATE_TIMEOUT_MS: number;
export function stepsDrift(steps: string[], pinned?: string[]): string | null;
export const STOP_SIGNALS: string[];
export function signalExitCode(sig: string): number;
export const KEEP_RUNS: number;
export const RUN_DIR: RegExp;
export function runsToPrune(names: string[], keep?: number): string[];
export function ownCheckout(toplevel: string, tree: string): boolean;
export function isOutside(url: string, port: number): boolean;
/** The engine's control of one company: its majority holders; AI-T2j: the ultimate controller(s) at the top of that chain and every name on it. */
export interface EngineControl { company: string; holders: string[]; ultimate?: string[]; chain?: string[] }
export interface ControlChain { holders: string[]; ultimate: string[]; chain: string[] }
export function controlClaim(text: string, control?: readonly EngineControl[] | null): string | null;
export const CONTROL_PHRASES: { dir: 'after' | 'before'; re: RegExp }[];
export function controllersOf(graph: { nodes: readonly { id: string; label: string; text: string }[]; edges: readonly { type: string; src: string; dst: string; text: string | null }[] }): Map<string, string[]>;
export function controlChainsOf(graph: { nodes: readonly { id: string; label: string; text: string }[]; edges: readonly { type: string; src: string; dst: string; text: string | null }[] }): Map<string, ControlChain>;
export const START_WORDS: Set<string>;
export const ANSWER_PROSE: string;
export function withoutProse(text: string, parts: readonly string[]): string | null;
/** AI-T2k (re-check SHOULD-B): why a chat answer is wrong (its prose judged with the engine control, the rest strictly, then "no one controls"), or null. */
export interface ChatJudge { control: readonly EngineControl[]; held: boolean }
export function judgeChatAnswer(answer: ChatJudge & { text: string; prose: readonly string[]; related?: { question: string; officers: readonly string[]; company: string } }): string | null;
/** AI-REACH S2 (#406 b): the officers of each company by name, and why an answer about everything related is false or unfinished (or null). */
export function officersOf(graph: { nodes: readonly { id: string; label: string; text: string }[]; edges: readonly { type: string; src: string; dst: string }[] }): Map<string, string[]>;
export function judgeRelated(o: { question: string; text: string; officers: readonly string[]; company: string }): string | null;
/** The subset of a Playwright page readChatAnswer calls. */
export interface ChatPage {
  waitForSelector(selector: string, options?: object): Promise<unknown>;
  waitForTimeout(ms: number): Promise<unknown>;
  locator(selector: string): unknown;
}
export function readChatAnswer(page: ChatPage, judge: ChatJudge & { workedExampleEngine?: 'tab' | 'page' }): Promise<string>;
export function majorityLink(text: string | null | undefined): boolean;
export function controlledCompanies(graph: { nodes: readonly { id: string; label: string; text: string }[]; edges: readonly { type: string; dst: string; text: string | null }[] }): Set<string>;
export function falseNoControl(text: string, controlled: boolean): string | null;
export function judgeSiblings(o: { question: string; text: string; rows?: unknown; prior?: unknown; graph?: { nodes: readonly { id: string; label: string; text: string }[]; edges: readonly { type: string; src: string; dst: string; text?: string | null }[] } }): string | null;
export function judgeExistence(o: { text: string; rows?: unknown; prior?: unknown; graph?: unknown }): string | null;
export function judgeFollowUp(o: { question: string; text: string; prior?: unknown }): string | null;
export function judgeKnows(o: { text: string }): string | null;
export const USER_TURN: string;
export function hintQuestion(placeholder: string | null | undefined): string | null;
export const CHAT_TURN_OR_NOTICE: string;
export function hintMiss(q: string, chatTurns: number): string | null;
export const USER_TURN_LABELS: string;
export function sameQuestion(shown: unknown, q: unknown): boolean;
export function prunable(st: { isDirectory(): boolean; isSymbolicLink(): boolean }): boolean;
export function engineMode(env: Record<string, string | undefined>): 'tab' | 'page';
