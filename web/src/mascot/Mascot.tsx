import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { MascotState } from '../contracts/mascot';
import { applyAim, type AimElement, type Side } from './aim';
import { createMascotMachine, type MascotMachine, type MascotOptions, type MascotTarget, type MascotVariant } from './machine';
import { getPersona, type PersonaEntry } from './registry';
import './mascot.css';

export interface MascotProps {
  state: MascotState;
  /** foot_tap on thinking, else ignored. */
  variant?: MascotVariant | null;
  /** Centre of the highlighted node, in screen pixels. Only used while highlighting. */
  target?: MascotTarget | null;
  /** Which side of the V the graph is on. Default left. */
  side?: Side;
  /** The pose drawn, when it is only a look (the chat header's idle nap, wake and wave). The words (alt, status) stay those of `state`. Default: `state`. */
  look?: MascotState;
  /** Square pixel size. The manifest lists 48, 64, 96 and 128; 48 is the smallest that still reads. Default 64. A still persona with a ratio is this high. */
  size?: number;
  /** The persona: a registry id or an entry. Default and fallback is the V. */
  persona?: PersonaEntry | string;
  /** A still frame for the state (the user's reduced-motion choice). The CSS also honours prefers-reduced-motion by itself. */
  reducedMotion?: boolean;
  /** The machine's 5 s rule: the sleeping breath has been stopped. */
  still?: boolean;
  /** Render the visually hidden status line that says the state in words. Default true. */
  status?: boolean;
}

/** What a still persona says about each state, for the status line (the V says it through its own alt texts). */
const STATIC_STATE_WORDS: Record<MascotState, string> = {
  asleep: 'resting',
  waking: 'waking up',
  listening: 'listening',
  thinking: 'thinking',
  highlighting: 'pointing at the graph',
  done: 'done',
  error: 'having a problem',
};

/** The mascot. It shows a state; it never decides one (the machine does). */
export function Mascot(props: MascotProps) {
  const { state, side = 'left', size = 64, reducedMotion = false, still = false, status = true } = props;
  const persona = getPersona(props.persona);
  const svgRef = useRef<SVGSVGElement>(null);
  const target = props.target ?? null;

  const maxDeg = persona.kind === 'rig' ? persona.manifest.aim.max_angle_deg : 0;
  useLayoutEffect(() => {
    if (persona.kind === 'rig' && svgRef.current) applyAim(svgRef.current as unknown as AimElement, props.look ?? state, target, side, maxDeg);
  }, [persona, state, props.look, target?.x, target?.y, side, size, maxDeg]);

  if (persona.kind === 'static') {
    // One still image for every state. The state shows in the frame around it (a soft glow, see mascot.css); the image never moves.
    return (
      <span class="mascot" data-persona={persona.id}>
        <span class="mascot-frame" data-state={state} data-motion={reducedMotion || still ? 'off' : undefined}>
          <img class="mascot-img" src={persona.src} alt={persona.alt} width={persona.ratio ? Math.round(size * persona.ratio) : size} height={size} data-state={state} />
        </span>
        {status ? <span class="mascot-status" role="status">{`The assistant is ${STATIC_STATE_WORDS[state]}.`}</span> : null}
      </span>
    );
  }

  const alt = persona.manifest.alt[state];
  const drawn = props.look ?? state;
  const variant = drawn === 'thinking' && props.variant === 'foot_tap' ? 'foot_tap' : undefined;
  return (
    <span class="mascot" data-persona={persona.id}>
      <svg
        ref={svgRef}
        class={persona.rootAttrs.class}
        viewBox={persona.rootAttrs.viewBox}
        width={size}
        height={size}
        role="img"
        aria-label={alt}
        data-state={drawn}
        data-variant={variant}
        data-point={drawn === 'highlighting' && side === 'right' ? 'right' : undefined}
        data-motion={reducedMotion || still ? 'off' : undefined}
        dangerouslySetInnerHTML={{ __html: persona.inner }}
      />
      {status ? <span class="mascot-status" role="status">{alt}</span> : null}
    </span>
  );
}

/** One machine per component, re-rendering the caller on every change. dispose runs on unmount. */
export function useMascotMachine(options?: MascotOptions): { machine: MascotMachine; props: Pick<MascotProps, 'state' | 'variant' | 'target' | 'still'> } {
  const ref = useRef<MascotMachine | null>(null);
  if (!ref.current) ref.current = createMascotMachine(options);
  const machine = ref.current;
  const [, bump] = useState(0);
  useEffect(() => {
    const off = machine.subscribe(() => bump((n) => n + 1));
    return () => {
      off();
      machine.dispose();
    };
  }, [machine]);
  return { machine, props: { state: machine.state, variant: machine.variant, target: machine.target, still: machine.still } };
}
