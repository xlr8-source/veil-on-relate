// The one header of both Explore panels (MODE-PANELS, direction A): a mark slot, the mode label and one plain line, on an opaque band with a
// hairline under it. The chat puts the V and Archie in the slot, the Without AI panel a small node mark. The words are handed in: the page
// computes them (pages/explore/modeHead.ts), so this component never invents a header. With no words it draws the mark alone. A status line
// (the tab runtime starting or not running, R2 W5b) is drawn under the line only when the words carry one.
import type { ComponentChildren } from 'preact';
import './modeHead.css';

/** The label and the line; `status` (R2 W5b, Without AI only): the tab runtime's one status line under them, when there is one. */
export interface ModeHeadText { label: string; line: string; status?: string | null }

export interface ModeHeadProps {
  /** What stands in the slot before the words (drawn as given; a decorative mark carries its own aria-hidden). */
  mark: ComponentChildren;
  /** The label and the line, or null for none. */
  text: ModeHeadText | null | undefined;
  /** The panel's own class on the band, after mode-head (chat-head, relate-head). */
  class?: string;
  /** Hooks on the band and on the line (data-* attributes the panels' tests and gates read). */
  hook?: Record<string, string>;
  lineHook?: Record<string, string>;
}

export function ModeHead({ mark, text, class: own, hook, lineHook }: ModeHeadProps) {
  return (
    <header class={own ? `mode-head ${own}` : 'mode-head'} {...hook}>
      <span class="mode-head-mark">{mark}</span>
      {text ? (
        <div class="mode-head-text">
          <h2 class="mode-head-label">{text.label}</h2>
          <p class="mode-head-line" {...lineHook}>{text.line}</p>
          {text.status ? <p class="mode-head-status" data-mode-head="status">{text.status}</p> : null}
        </div>
      ) : null}
    </header>
  );
}
