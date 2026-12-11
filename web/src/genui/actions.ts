// The four actions of the UI contract (zoom, highlight, run, copy) and the one place they turn into graph calls.
// A component never touches the graph itself: it hands an Action, or a hover, to the hub.
import type { Action, Command, NodeId, Refs, Sync } from '../contracts/ui';
import type { GraphDriver } from './graphlink';

export interface ActionHubOptions {
  /** The mounted graph, or null when there is none (the actions then do nothing to a graph). */
  graph: Pick<GraphDriver, 'apply' | 'zoomTo'> | null;
  /** Gets a `run` command: the app sends it to the backend. */
  run?: (command: Command) => void;
  /** Writes to the clipboard. Defaults to the browser clipboard. */
  copy?: (text: string) => Promise<void> | void;
  /** The state the graph returns to when a hover ends. One hub serves one graph; the newest answer sets it (see setStanding). */
  base: Sync;
  /**
   * Whether a graph sits beside the cards. Default: a graph was given. The chat passes true even in the moment before its graph mounts,
   * so the cards do not change shape when the graph arrives. The Landing has none, and its cards then draw as plain examples.
   */
  hasGraph?: boolean;
}

export interface ActionHub {
  /** True when a graph sits beside the cards (Explore). False on the Landing: a hop is then text, and the chips read as an example. */
  readonly hasGraph: boolean;
  /** A click: zoom, highlight (becomes the standing state), run, or copy. */
  dispatch(action: Action): void;
  /** A hover or keyboard focus. Only a highlight can be transient; null means the pointer left. */
  hover(action: Action | null): void;
  /** Show these nodes and edges, with this glow order, and keep them (proof, replay of a chain). */
  show(refs: Refs, glow?: NodeId[]): void;
  /** Copy text. True when it was written. */
  copy(text: string): Promise<boolean>;
  /** The standing state. */
  standing(): Sync;
  /** The newest answer arrived: its sync is the new standing state, and goes to the graph. Older answers never call this. */
  setStanding(sync: Sync, apply?: boolean): void;
}

export function createActionHub(opts: ActionHubOptions): ActionHub {
  let base = opts.base;
  // The restore after a hover waits one frame. A browser runs microtasks after every event listener, so a microtask would
  // fire between mouseleave on one row and mouseenter on the next; a frame never does. The next hover cancels it.
  let pendingRestore: (() => void) | null = null;
  const later = (fn: () => void): (() => void) => {
    if (typeof requestAnimationFrame === 'function') {
      const id = requestAnimationFrame(fn);
      return () => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); };
    }
    const id = setTimeout(fn, 0);
    return () => clearTimeout(id);
  };
  const cancelRestore = () => {
    pendingRestore?.();
    pendingRestore = null;
  };

  const applySync = (sync: Sync) => opts.graph?.apply(sync);
  const withRefs = (refs: Refs, glow: NodeId[] = []): Sync => ({
    highlight: { nodes: [...refs.nodes], edges: [...refs.edges] }, glow, focus: base.focus,
  });

  const hub: ActionHub = {
    hasGraph: opts.hasGraph ?? opts.graph !== null,

    dispatch(action) {
      switch (action.do) {
        case 'zoom': opts.graph?.zoomTo(action.node); return;
        case 'highlight': hub.show({ nodes: action.nodes, edges: action.edges }); return;
        case 'run': opts.run?.(action.command); return;
        case 'copy': void hub.copy(action.text); return;
      }
    },

    hover(action) {
      if (action === null) {
        // Leaving one row to enter the next must not flash the standing state in between.
        cancelRestore();
        pendingRestore = later(() => {
          pendingRestore = null;
          applySync(base);
        });
        return;
      }
      if (action.do !== 'highlight') return;
      cancelRestore();
      applySync(withRefs({ nodes: action.nodes, edges: action.edges }));
    },

    show(refs, glow = []) {
      cancelRestore();
      base = withRefs(refs, glow);
      applySync(base);
    },

    async copy(text) {
      try {
        if (opts.copy) await opts.copy(text);
        else if (typeof navigator !== 'undefined' && navigator.clipboard) await navigator.clipboard.writeText(text);
        else return false;
        return true;
      } catch {
        return false;
      }
    },

    standing: () => base,

    setStanding(sync, apply = true) {
      base = sync;
      cancelRestore();
      if (apply) applySync(base);
    },
  };
  return hub;
}
