// THE large-steps switch (FX0b, Orbit ruling 19 Nov on BIG-DEMO B2/B3). The public page offers the Focus and 1k size steps only:
// on the earlier 9,600-node demo world (the shipped demo is now 800 nodes, OWNER-998), 10k and All drew one grey disc with nothing readable in it, at about 4 frames a second on software
// rendering. This constant is the only place the switch is written, and the size control (GraphControls.tsx) reads it.
//   false (every committed build): Explore and /bench/ offer Focus and 1k.
//   true  (a maintainer's own build): all four steps, Focus, 1k, 10k and All, to measure or look at the large views.
// To turn it on: set it to true here, then `npm --prefix web run dev` or `npm --prefix web run build:site`. Never commit it on:
// src/graph/largeSteps.test.tsx fails while it is true. It is a build-time constant on purpose, not an address flag: nothing a judge
// can type reaches the large views, and the same commit always gives the same build.
import { SIZE_STEPS, type SizeStep } from './sizes';

export const LARGE_STEPS = false;

/** The steps a public build offers. */
export const PUBLIC_STEPS: readonly SizeStep[] = ['focus', '1k'];

/** The steps the size control offers: all four with the switch on, Focus and 1k with it off. */
export const offeredSteps = (large: boolean = LARGE_STEPS): readonly SizeStep[] => (large ? SIZE_STEPS : PUBLIC_STEPS);
