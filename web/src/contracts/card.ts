// web/src/contracts/card.ts (OWNER-1041): the one contract between the agent lane (builds cards) and the genui lane (draws them).
import type { ChainCard } from './ui';
import type { Graph } from '../genui/spec';
import type { Lit } from '../agent/rows';
import type { FlagId } from '../insights/flags';

export interface RankedRow { id: string; name: string; kind: string; text: string; value?: number; lit?: Lit | null }
export type TableCell = string | { text: string; node: string };
/** A column of a facts block: the node it is about, named by the page graph. */
export interface Side { id: string; text: string; lit: Lit }
/** One fact: a page label, then one cell per side ('' when that side has none). cells.length === max(1, sides.length). */
export interface FactRow { label: string; cells: TableCell[] }
/** One Insights flag and the rows that show it. Every string is the page's own (ui_text) or a page-graph name. */
export interface FlagItem { flag: FlagId; title: string; reason: string; weak: boolean; rows: RankedRow[]; note: string | null }
export type BoundBlock =
  | { k: 'heading'; id: string; text: string }
  | { k: 'stat'; text: string; label: string; scope: string }
  | { k: 'ranked'; rows: RankedRow[]; note: string | null }
  | { k: 'table'; cols: string[]; rows: { cells: TableCell[]; lit?: Lit | null }[]; note: string | null }
  | { k: 'chain'; chain: ChainCard }
  | { k: 'groups'; title: string; groups: { title: string; rows: RankedRow[] }[] }
  | { k: 'section'; title: string }
  | { k: 'facts'; sides: Side[]; rows: FactRow[] }
  | { k: 'flags'; items: FlagItem[] }
  | { k: 'next'; title: string; items: string[] }
  | { k: 'bars'; title: string; mode: 'count' | 'share'; bars: BarItem[]; scope: string };
/** One bar. `text` is the figure drawn ("42" or "95.3%"); `aria` is the whole line read out ("United States: 42 companies"). `others` marks the folded rest. */
export interface BarItem { label: string; value: number; text: string; aria: string; others: boolean; lit: Lit | null }
export interface BoundView { lead: string; more?: string; blocks: BoundBlock[]; footer: string | null; graph?: Graph; lit: Lit; lang?: 'en' | 'fr' }
