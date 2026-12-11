// The tooltips of the Insights charts. One tooltip element for the page, driven by plain attributes on the chart elements, so a chart only says what each part is:
//   data-tip       what the part is (its name),            data-tip-note  its count and percent (and the series, for a two-series column)
//   data-tipgroup  on the chart: it is ONE keyboard stop, its parts (`tabindex`) are reached with the arrow keys, Home and End (roving tabindex)
// Hover and keyboard focus show the same thing. Esc hides it, a scroll moves it with its part (it is placed in window coordinates). It never takes the pointer. Everything here works on the parent chain and
// child list only, so it runs the same on a real page and on the test DOM.
type Node_ = HTMLElement;

/** The part a pointer or focus is on: the element, or the nearest ancestor, that carries a tip. */
function partOf(from: EventTarget | null): Node_ | null {
  let n = from as Node_ | null;
  while (n && typeof n.getAttribute === 'function') {
    if (n.getAttribute('data-tip')) return n;
    n = n.parentNode as Node_ | null;
  }
  return null;
}

/** The parts of a chart that the keyboard reaches, in document order. */
function stopsOf(group: Node_): Node_[] {
  const out: Node_[] = [];
  const walk = (n: Node_): void => {
    for (const c of Array.from(n.childNodes) as Node_[]) {
      if (typeof c.getAttribute !== 'function') continue;
      if (c.getAttribute('data-tip') && c.getAttribute('tabindex') !== null) out.push(c);
      walk(c);
    }
  };
  walk(group);
  return out;
}

function groupOf(from: Node_): Node_ | null {
  let n: Node_ | null = from;
  while (n && typeof n.getAttribute === 'function') {
    if (n.getAttribute('data-tipgroup') !== null) return n;
    n = n.parentNode as Node_ | null;
  }
  return null;
}

/** Attach the tooltip to a page root; the tooltip element itself lives in `host` (the body: it is placed in window coordinates and must not change what the page root holds). Returns the cleanup. */
export function attachTips(root: Node_, host?: Node_): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};   // no page (rendered to a string, or the test DOM is gone)
  const tip = document.createElement('div');
  // The chart part already exposes this same text as its accessible name.
  tip.setAttribute('aria-hidden', 'true');
  tip.setAttribute('class', 'ins-tip');
  const title = document.createElement('b');
  const note = document.createElement('span');
  tip.appendChild(title);
  tip.appendChild(note);
  (host ?? document.body).appendChild(tip);
  let on: Node_ | null = null;

  const hide = (): void => {
    if (!on) return;
    on = null;
    tip.removeAttribute('data-open');
  };
  const fill = (el: Node_): void => {
    title.textContent = el.getAttribute('data-tip') ?? '';
    note.textContent = el.getAttribute('data-tip-note') ?? '';
  };
  const show = (el: Node_): void => {
    if (on === el) return;
    hide();
    on = el;
    fill(el);
    tip.setAttribute('data-open', '');
    place(el);
  };
  const place = (el: Node_): void => {
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const vw = (typeof window.innerWidth === 'number' ? window.innerWidth : 1024);
    const gap = 8;
    const left = Math.max(gap, Math.min(r.left + r.width / 2 - t.width / 2, vw - t.width - gap));
    // above the part, or below it when there is no room above
    const above = r.top - t.height - gap;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(above >= gap ? above : r.top + r.height + gap)}px`;
  };

  const onOver = (e: Event): void => { const el = partOf(e.target); if (el) show(el); };
  const onOut = (e: Event): void => {
    const el = partOf(e.target);
    // moving between two parts shows the next one in the same event round; leaving to nothing hides
    if (el && el === on) hide();
  };
  const onKey = (e: Event): void => {
    const k = (e as KeyboardEvent).key;
    if (k === 'Escape') { hide(); return; }
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(k)) return;
    const from = partOf(e.target);
    const group = from && groupOf(from);
    if (!from || !group) return;
    const stops = stopsOf(group);
    const at = stops.indexOf(from);
    if (at < 0) return;
    const to = k === 'Home' ? 0 : k === 'End' ? stops.length - 1 : (at + (k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1) + stops.length) % stops.length;
    e.preventDefault();
    for (const s of stops) s.setAttribute('tabindex', s === stops[to] ? '0' : '-1');
    stops[to]!.focus();
  };
  // the page moves under a tooltip (a focus that scrolls the chart into view, a wheel): it follows its part
  const follow = (): void => { if (on) place(on); };
  // the words of a part change while its tip is open (the copy button turns "Copy name" into "Copied"): the open tip says the new words
  const reread = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (on) { fill(on); place(on); } }) : null;
  reread?.observe(root, { attributes: true, attributeFilter: ['data-tip', 'data-tip-note'], subtree: true });

  root.addEventListener('mouseover', onOver);
  root.addEventListener('mouseout', onOut);
  root.addEventListener('focusin', onOver);
  root.addEventListener('focusout', onOut);
  root.addEventListener('keydown', onKey);
  window.addEventListener('scroll', follow, { passive: true });
  return () => {
    root.removeEventListener('mouseover', onOver);
    root.removeEventListener('mouseout', onOut);
    root.removeEventListener('focusin', onOver);
    root.removeEventListener('focusout', onOut);
    root.removeEventListener('keydown', onKey);
    window.removeEventListener('scroll', follow);
    reread?.disconnect();
    hide();
    tip.remove();
  };
}
