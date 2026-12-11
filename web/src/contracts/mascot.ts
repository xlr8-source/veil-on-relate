// TS shape of contracts/mascot.schema.json: one swappable asset behind one interface, seven states.
import { arr, bool, int, obj, oneOf, str } from './common';

export const MASCOT_STATES = ['asleep', 'waking', 'listening', 'thinking', 'highlighting', 'done', 'error'] as const;
export type MascotState = (typeof MASCOT_STATES)[number];

export const MASCOT_ASSET_KINDS = ['svg', 'lottie', 'sprite'] as const;

/** One state's asset (the schema's State definition). `file` is relative to the manifest folder, may end in #fragment. */
export interface MascotStateAsset { file: string; kind: (typeof MASCOT_ASSET_KINDS)[number]; loop: boolean; duration_ms: number }

export interface MascotManifest {
  id: string;
  name: string;
  licence: 'own' | 'licensed';
  source_note: string;
  states: Record<MascotState, MascotStateAsset>;
  variants?: { thinking_foot_tap?: MascotStateAsset };
  sizes: number[];
  alt: Record<MascotState, string>;
  hand_anchor_permille: { x: number; y: number };
  aim: { supported: boolean; max_angle_deg: number };
}

function asset(x: unknown, p: string): MascotStateAsset {
  const o = obj(x, p, ['file', 'kind', 'loop', 'duration_ms']);
  return {
    file: str(o.file, `${p}.file`), kind: oneOf(o.kind, `${p}.kind`, MASCOT_ASSET_KINDS),
    loop: bool(o.loop, `${p}.loop`), duration_ms: int(o.duration_ms, `${p}.duration_ms`, 0, 60000),
  };
}

export function parseMascotManifest(x: unknown): MascotManifest {
  const o = obj(x, 'manifest', ['id', 'name', 'licence', 'source_note', 'states', 'sizes', 'alt', 'hand_anchor_permille', 'aim']);
  const states = obj(o.states, 'manifest.states', MASCOT_STATES);
  const alt = obj(o.alt, 'manifest.alt', MASCOT_STATES);
  const hand = obj(o.hand_anchor_permille, 'manifest.hand_anchor_permille', ['x', 'y']);
  const aim = obj(o.aim, 'manifest.aim', ['supported', 'max_angle_deg']);
  const variants = o.variants === undefined ? undefined : obj(o.variants, 'manifest.variants');
  const m: MascotManifest = {
    id: str(o.id, 'manifest.id'),
    name: str(o.name, 'manifest.name'),
    licence: oneOf(o.licence, 'manifest.licence', ['own', 'licensed'] as const),
    source_note: str(o.source_note, 'manifest.source_note'),
    states: Object.fromEntries(MASCOT_STATES.map((s) => [s, asset(states[s], `manifest.states.${s}`)])) as MascotManifest['states'],
    sizes: arr(o.sizes, 'manifest.sizes', (v, p) => int(v, p, 16, 1024)),
    alt: Object.fromEntries(MASCOT_STATES.map((s) => [s, str(alt[s], `manifest.alt.${s}`)])) as MascotManifest['alt'],
    hand_anchor_permille: { x: int(hand.x, 'manifest.hand_anchor_permille.x', 0, 1000), y: int(hand.y, 'manifest.hand_anchor_permille.y', 0, 1000) },
    aim: { supported: bool(aim.supported, 'manifest.aim.supported'), max_angle_deg: int(aim.max_angle_deg, 'manifest.aim.max_angle_deg', 0, 180) },
  };
  if (variants?.thinking_foot_tap !== undefined) m.variants = { thinking_foot_tap: asset(variants.thinking_foot_tap, 'manifest.variants.thinking_foot_tap') };
  return m;
}
