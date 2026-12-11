// No WebGL 2: the same nodes as a plain list, with their links, and the same highlight. Also the capability probe.
import type { EdgeChip, NodeChip } from '../contracts/ui';
import type { GraphMarks } from './graphState';
import { G } from './strings';
import type { GraphEvents, Renderer, RenderModel } from './types';

/** True when a WebGL 2 context can be made in this document. Never throws. */
export function hasWebGL2(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  try {
    if (!doc || typeof doc.createElement !== 'function') return false;
    const canvas = doc.createElement('canvas');
    return !!canvas.getContext('webgl2');
  } catch {
    return false;
  }
}

/** Shown in place of a picture the renderer gave up on (its frame loop threw again and again). Plain words, no blame, one way out. */
export const DRAW_FAILED_NOTICE = 'This view could not be drawn here. Try a smaller size.';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const KIND: Record<NodeChip['label'], string> = { Company: 'Company', Entity: 'Entity', Person: 'Person' };

/** The most nodes the list holds, and the most links among them. Past it the list says so (G.listCap): it shows the first rows of this view. */
export const MAX_ROWS = 500;
/** Height of one row of the list in px, and what the pager, the note and the padding take: the rows that fit in a stage are counted from these. */
const ROW_PX = 30;
const CHROME_PX = 128;
/** The share of a page's rows that go to the nodes (the rest to the links). */
const NODE_SHARE = 0.55;

export interface ListOptions {
  /** Rows (nodes and links together) one page may hold. The list pages instead of scrolling inside the stage (E9). Default: no paging. */
  rows?: number;
  /** The page shown, from 0. Clamped. */
  page?: number;
}

/** Rows that fit in a host `height` px tall, at least 4 so a page is never empty of meaning. */
export const rowsFor = (height: number): number => Math.max(4, Math.floor((height - CHROME_PX) / ROW_PX));

/** How the rows of one page are split between the node list and the link list, and how many pages the lists need. */
export function pageSplit(nodeCount: number, linkCount: number, rows: number): { nodesPer: number; linksPer: number; pages: number } {
  const nodesPer = Math.max(2, Math.round(rows * NODE_SHARE));
  const linksPer = Math.max(2, rows - nodesPer);
  return { nodesPer, linksPer, pages: Math.max(1, Math.ceil(nodeCount / nodesPer), Math.ceil(linkCount / linksPer)) };
}

/** The row button that opens a node's card, by the node's id (the id is escaped for a quoted attribute selector), or null. */
export function listRowOf(root: ParentNode, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-open="${id.replace(/["\\]/g, '\\$&')}"]`);
}

/** The list as HTML. Every text is escaped. Nodes the answer names carry `data-lit`. Each row is a button that opens the node's card. */
export function listHtml(nodes: readonly NodeChip[], edges: readonly EdgeChip[], marks: GraphMarks | null, counts: { nodes: number; edges: number }, opts: ListOptions = {}): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lit = (id: string) => marks?.nodes.get(id)?.mark === 'lit' || (marks?.nodes.get(id)?.glow ?? null) !== null;
  const cap = nodes.slice(0, MAX_ROWS);
  const capIds = new Set(cap.map((n) => n.id));
  const linksIn = edges.filter((e) => capIds.has(e.src) && capIds.has(e.dst));
  const capLinks = linksIn.slice(0, MAX_ROWS);
  const paged = opts.rows !== undefined;
  const split = paged ? pageSplit(cap.length, capLinks.length, opts.rows!) : { nodesPer: MAX_ROWS, linksPer: MAX_ROWS, pages: 1 };
  const page = Math.min(Math.max(0, opts.page ?? 0), split.pages - 1);
  const shown = cap.slice(page * split.nodesPer, (page + 1) * split.nodesPer);
  const items = shown
    .map((n) => `<li data-id="${esc(n.id)}"${lit(n.id) ? ' data-lit="true"' : ''}><button type="button" class="graph-list-open" data-open="${esc(n.id)}"><span class="graph-list-kind">${KIND[n.label]}</span> <span class="graph-list-name">${esc(n.text)}</span>${n.sub ? ` <span class="graph-list-sub">${esc(n.sub)}</span>` : ''}</button></li>`)
    .join('');
  const links = capLinks
    .slice(page * split.linksPer, (page + 1) * split.linksPer)
    .map((e) => {
      const a = byId.get(e.src)?.text ?? e.src;
      const b = byId.get(e.dst)?.text ?? e.dst;
      const verb = e.type === 'CONTROLS' ? 'has significant control of' : 'is an officer of'; // AI-T2c: never "controls" for a link
      return `<li data-id="${esc(e.id)}"${marks?.edges.get(e.id)?.mark === 'lit' ? ' data-lit="true"' : ''}>${esc(a)} ${verb} ${esc(b)}${e.text ? `, ${esc(e.text)}` : ''}</li>`;
    })
    .join('');
  // the cap bites (more nodes, or more links among the listed ones, than it holds): said first, on every page (FX0c)
  const capped = nodes.length > MAX_ROWS || linksIn.length > MAX_ROWS ? `<p class="graph-list-cap">${esc(G.listCap(MAX_ROWS))}</p>` : '';
  const pager = split.pages > 1
    ? `<nav class="graph-list-pager" aria-label="${esc(G.pagerName)}"><button type="button" class="graph-list-page" data-page="prev"${page === 0 ? ' disabled' : ''}>${esc(G.pagePrev)}</button><span class="graph-list-pages">${esc(G.pageOf(page + 1, split.pages))}</span><button type="button" class="graph-list-page" data-page="next"${page >= split.pages - 1 ? ' disabled' : ''}>${esc(G.pageNext)}</button></nav>`
    : '';
  const note = `<p class="graph-list-note">${esc(G.listNoWebgl)}</p>`;
  return `<section class="graph-list" aria-label="The graph as a list: ${counts.nodes} nodes and ${counts.edges} links">${note}${capped}<ul class="graph-list-nodes">${items}</ul><ul class="graph-list-links" aria-label="Links">${links}</ul>${pager}</section>`;
}

export class ListRenderer implements Renderer {
  private model: RenderModel | null = null;
  private marks: GraphMarks | null = null;
  private page = 0;
  private click: ((e: Event) => void) | null = null;
  constructor(private el: HTMLElement, private events: Pick<GraphEvents, 'onSelect'> = {}) {
    if (typeof el.addEventListener === 'function') {
      this.click = (e) => this.onClick(e);
      el.addEventListener('click', this.click);
    }
  }
  show(model: RenderModel): void {
    this.model = model;
    this.page = 0;
    this.paint();
  }
  mark(marks: GraphMarks): void {
    this.marks = marks;
    this.paint();
  }
  private onClick(e: Event): void {
    const target = e.target as Element | null;
    const open = target?.closest?.('[data-open]');
    if (open) {
      this.events.onSelect?.(open.getAttribute('data-open'), (e as MouseEvent).detail === 0 ? 'keyboard' : 'pointer');
      return;
    }
    const pager = target?.closest?.('[data-page]');
    if (pager && this.model) {
      this.page += pager.getAttribute('data-page') === 'next' ? 1 : -1;
      this.paint();
      const again = this.el.querySelector<HTMLElement>(`[data-page="${pager.getAttribute('data-page')}"]:not([disabled])`) ?? this.el.querySelector<HTMLElement>('[data-page]:not([disabled])');
      again?.focus();
    }
  }
  private paint(): void {
    if (!this.model) return;
    const height = this.el.clientHeight;
    const rows = typeof height === 'number' && height > 0 ? rowsFor(height) : undefined;
    this.el.innerHTML = listHtml(this.model.nodes, this.model.edges, this.marks, { nodes: this.model.nodes.length, edges: this.model.edges.length }, { ...(rows !== undefined ? { rows } : {}), page: this.page });
  }
  zoomTo(): void {}
  zoomBy(): void {}
  fit(): void {}
  screenPos(): null { return null; }
  destroy(): void {
    if (this.click && typeof this.el.removeEventListener === 'function') this.el.removeEventListener('click', this.click);
    this.el.innerHTML = '';
    this.model = null;
  }
}
