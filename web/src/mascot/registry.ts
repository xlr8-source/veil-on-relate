// Who sits behind the chat mascot. The V rig is always here. With the brand switch on (brandSwitch.ts) there is also "archie": one
// official still image, no state machine. `chatPersona()` is what the chat asks for: Archie with the switch on, the V with it off.
// The Landing's pair figure draws a different pose of Archie (`landingPersona()`): one pose per spot, never the same file twice (brandAssets.ts).
import type { MascotManifest } from '../contracts/mascot';
import { BRAND_ON } from '../brand';
import { ARCHIE_CHAT_ALT, ARCHIE_CHAT_FILE, ARCHIE_CHAT_RATIO, ARCHIE_LAPTOP_ALT, ARCHIE_LAPTOP_FILE, brandFileUrl } from '../brandAssets';
import { V_MANIFEST, V_SVG_INNER, V_SVG_ROOT_ATTRS } from './rig';

export interface RigPersona {
  kind: 'rig';
  id: string;
  manifest: MascotManifest;
  rootAttrs: { class: string; viewBox: string };
  inner: string;
}
/** One still image for every state. No machine drives it. */
export interface StaticPersona {
  kind: 'static';
  id: string;
  src: string;
  alt: string;
  /** Width over height of the picture, when it is not square. The image is then drawn at size high and size times ratio wide: no letterbox. */
  ratio?: number;
}
export type PersonaEntry = RigPersona | StaticPersona;

export const V_PERSONA: RigPersona = { kind: 'rig', id: 'v', manifest: V_MANIFEST, rootAttrs: V_SVG_ROOT_ATTRS, inner: V_SVG_INNER };

/** Archie, as the Relate kit shows him (front, smiling). The file is used unchanged; the motion lives in the frame around it (Mascot.tsx, mascot.css). Null with the switch off. */
export const ARCHIE_PERSONA: StaticPersona | null = BRAND_ON ? { kind: 'static', id: 'archie', src: brandFileUrl(ARCHIE_CHAT_FILE), alt: ARCHIE_CHAT_ALT, ratio: ARCHIE_CHAT_RATIO } : null;
/** Archie on the laptop, for the Landing's pair figure. Not a chat persona, so it is not in `PERSONAS`. Null with the switch off. */
const LANDING_ARCHIE: StaticPersona | null = BRAND_ON ? { kind: 'static', id: 'archie-laptop', src: brandFileUrl(ARCHIE_LAPTOP_FILE), alt: ARCHIE_LAPTOP_ALT } : null;

export const PERSONAS: Record<string, PersonaEntry> = ARCHIE_PERSONA ? { v: V_PERSONA, archie: ARCHIE_PERSONA } : { v: V_PERSONA };

/**
 * The persona the chat shows beside the live V: Archie with the brand switch on, the V with it off. A bare `getPersona()` is still the V.
 * The chat draws the V (always alive, on the left) and, when this is a still image, this persona on the right; with the switch off this is the
 * V again, so the chat draws the V once.
 */
export function chatPersona(): PersonaEntry {
  return ARCHIE_PERSONA ?? V_PERSONA;
}

/** What stands beside the live V on the Landing: Archie on the laptop with the switch on, the V alone with it off (the pair is then one figure, centred). */
export function landingPersona(): PersonaEntry {
  return LANDING_ARCHIE ?? V_PERSONA;
}

/** An entry, an id, or nothing. An unknown id falls back to the V so the chat never ends up with no mascot. */
export function getPersona(p?: PersonaEntry | string): PersonaEntry {
  if (typeof p === 'object') return p;
  return (p !== undefined && PERSONAS[p]) || V_PERSONA;
}
