export interface JudgeNode { id?: string; label?: string; name?: string; text?: string }
export interface JudgeRows { nodes?: readonly JudgeNode[]; edges?: readonly { type: string; src: string; dst: string; text?: string | null }[]; }
export interface EngineControl { company: string; holders: string[]; ultimate?: string[]; chain?: string[] }
export interface ControlChain { holders: string[]; ultimate: string[]; chain: string[] }
export function controlClaim(text: string, control?: readonly EngineControl[] | null): string | null;
export const CONTROL_PHRASES: { dir: 'after' | 'before'; re: RegExp }[];
export function controllersOf(graph: JudgeRows): Map<string, string[]>;
export function controlChainsOf(graph: JudgeRows): Map<string, ControlChain>;
export const START_WORDS: Set<string>;
export function judgeRelated(o: { question: string; text: string; officers: readonly string[]; company: string }): string | null;
export function coreOf(name: string): string;
export function officersOf(graph: JudgeRows): Map<string, string[]>;
export function majorityLink(text: string | null | undefined): boolean;
export function controlledCompanies(graph: JudgeRows): Set<string>;
export function falseNoControl(text: string, controlled: boolean): string | null;
export function judgeSiblings(o: { question: string; text: string; rows?: unknown; prior?: unknown; graph?: JudgeRows }): string | null;
export function judgeExistence(o: { text: string; rows?: unknown; prior?: unknown; graph?: unknown }): string | null;
export function judgeFollowUp(o: { question: string; text: string; rows?: unknown; prior?: unknown }): string | null;
export function judgeKnows(o: { text: string; rows?: unknown; prior?: unknown }): string | null;
export function judgeQueryFigure(o: { text: string; rows?: unknown }): string | null;
