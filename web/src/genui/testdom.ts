// Test helper (never imported by the app): a very small fake DOM that Preact can render into under Node, so the tests can
// click, hover and read real component output without a browser and without a new dependency.
import { render, type ComponentChild } from 'preact';
import { act } from 'preact/test-utils';

type Listener = (event: FakeEvent) => void;
export interface FakeEvent {
  type: string;
  key?: string;
  target: FakeElement | null;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [extra: string]: unknown;
}

export class FakeNode {
  nodeType = 1;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  ownerDocument: unknown = null;
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get nextSibling(): FakeNode | null {
    const list = this.parentNode?.childNodes;
    if (!list) return null;
    return list[list.indexOf(this) + 1] ?? null;
  }
  insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at < 0) this.childNodes.push(node);
    else this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode): FakeNode { return this.insertBefore(node, null); }
  removeChild(node: FakeNode): FakeNode {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) this.childNodes.splice(at, 1);
    node.parentNode = null;
    return node;
  }
  remove(): void { this.parentNode?.removeChild(this); }
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v: string) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    if (v) this.appendChild(new FakeText(v));
  }
}

export class FakeText extends FakeNode {
  override nodeType = 3;
  data: string;
  constructor(data: string) { super(); this.data = data; }
  get nodeValue(): string { return this.data; }
  set nodeValue(v: string) { this.data = v; }
  override get textContent(): string { return this.data; }
  override set textContent(v: string) { this.data = v; }
}

export class FakeComment extends FakeText {
  override nodeType = 8;
  override get textContent(): string { return ''; }
  override set textContent(_v: string) {}
}

export class FakeElement extends FakeNode {
  localName: string;
  namespaceURI: string | null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  style: Record<string, string> & { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  constructor(name: string, ns: string | null) {
    super();
    this.localName = name;
    this.namespaceURI = ns;
    const styles: Record<string, string> = {};
    this.style = Object.assign(styles, {
      setProperty: (k: string, v: string) => { styles[k] = v; },
      removeProperty: (k: string) => { delete styles[k]; },
    });
  }
  /** The fake DOM has no layout: a box of nothing, so code that measures (the V's aim) takes its "not visible" path. A test may set `box`. */
  box = { left: 0, top: 0, width: 0, height: 0 };
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return this.box; }
  get nodeName(): string { return this.localName.toUpperCase(); }
  get className(): string { return this.attrs.get('class') ?? ''; }
  set className(v: string) { this.attrs.set('class', v); }
  setAttribute(k: string, v: unknown): void { this.attrs.set(k, String(v)); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  addEventListener(type: string, fn: Listener): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  removeEventListener(type: string, fn: Listener): void { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn)); }

  /** Fire an event at this element and let it bubble, as the browser would for click and key events. */
  fire(type: string, extra: Record<string, unknown> = {}, bubble = true): FakeEvent {
    let stopped = false;
    const event: FakeEvent = {
      type, target: this, defaultPrevented: false, ...extra,
      preventDefault() { event.defaultPrevented = true; },
      stopPropagation() { stopped = true; },
    };
    let node: FakeNode | null = this;
    while (node instanceof FakeElement) {
      for (const fn of node.listeners.get(type) ?? []) (fn as (this: FakeElement, e: FakeEvent) => void).call(node, event);
      if (stopped || !bubble) break;
      node = node.parentNode;
    }
    return event;
  }
  click(): FakeEvent { return this.fire('click'); }
  key(key: string): FakeEvent { return this.fire('keydown', { key }); }
  hover(): FakeEvent { return this.fire('mouseenter', {}, false); }
  unhover(): FakeEvent { return this.fire('mouseleave', {}, false); }

  all(match: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (n: FakeNode) => {
      for (const c of n.childNodes) {
        if (c instanceof FakeElement) {
          if (match(c)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  find(match: (el: FakeElement) => boolean): FakeElement | null { return this.all(match)[0] ?? null; }
  byAttr(name: string, value?: string): FakeElement[] { return this.all((e) => (value === undefined ? e.attrs.has(name) : e.attrs.get(name) === value)); }
  byTag(tag: string): FakeElement[] { return this.all((e) => e.localName === tag); }
  byClass(cls: string): FakeElement[] { return this.all((e) => (e.className ?? '').split(/\s+/).includes(cls)); }
  get text(): string { return this.textContent.replace(/\s+/g, ' ').trim(); }
}

export interface FakeMedia { matches: boolean; media: string; addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void }

/** Install the fake globals Preact and the components read. Returns a cleanup. `reduced` is the prefers-reduced-motion answer. */
export function installDom(opts: { reduced?: boolean; clipboard?: { writeText(t: string): Promise<void> } | null } = {}): () => void {
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g['document'], window: g['window'], matchMedia: g['matchMedia'], navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), requestAnimationFrame: g['requestAnimationFrame'] };
  const doc = {
    createElement: (n: string) => new FakeElement(n, null),
    createElementNS: (ns: string | null, n: string) => new FakeElement(n, ns),
    createTextNode: (d: string) => new FakeText(String(d)),
    createComment: (d: string) => new FakeComment(String(d)),
    body: new FakeElement('body', null),
  };
  g['document'] = doc;
  const media = (q: string): FakeMedia => ({
    matches: q.includes('prefers-reduced-motion') ? !!opts.reduced : false,
    media: q, addEventListener() {}, removeEventListener() {},
  });
  g['matchMedia'] = media;
  g['window'] = Object.assign(new EventTarget(), { matchMedia: media, getComputedStyle: () => ({ getPropertyValue: () => '' }) });
  g['requestAnimationFrame'] = (fn: (t: number) => void) => setTimeout(() => fn(Date.now()), 0) as unknown as number;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: opts.clipboard ?? undefined } });
  return () => {
    g['document'] = saved.document;
    g['window'] = saved.window;
    g['matchMedia'] = saved.matchMedia;
    g['requestAnimationFrame'] = saved.requestAnimationFrame;
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator);
    else delete g['navigator'];
  };
}

export const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

/** Render a vnode into a fresh fake root and wait for effects. */
export async function mount(vnode: ComponentChild): Promise<FakeElement> {
  const root = new FakeElement('div', null);
  await act(() => { render(vnode, root as unknown as Element); });
  await tick(1);
  return root;
}

/** A GraphView stand-in: records every call, so a test can read what a component sent to the graph. */
export interface GraphCall { op: 'apply' | 'zoomTo'; arg: unknown }
export function graphDouble(positions: Record<string, { x: number; y: number }> = {}) {
  const calls: GraphCall[] = [];
  return {
    calls,
    apply(sync: unknown) { calls.push({ op: 'apply', arg: sync }); },
    zoomTo(id: string) { calls.push({ op: 'zoomTo', arg: id }); },
    screenPos(id: string) { return positions[id] ?? null; },
    counts() { return { loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step: '1k' as const, focus: null }; },
    getSize() { return '1k' as const; },
    last() { return calls[calls.length - 1]; },
    applied() { return calls.filter((c) => c.op === 'apply').map((c) => c.arg as { highlight: { nodes: string[]; edges: string[] }; glow: string[]; focus: string | null }); },
  };
}
