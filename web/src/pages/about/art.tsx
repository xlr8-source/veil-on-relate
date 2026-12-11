// The drawings of the About page. Each one is decoration (aria-hidden) and holds no word and no figure: the text beside it says what it
// shows. They are drawn with the graph's own marks (marks.tsx), so the page looks like the product it describes.
import type { JSX } from 'preact';
import { Node } from './marks';

/** The hero: a small invented world on a drawing sheet, one chain lit through it. */
export function WorldArt() {
  return (
    <svg class="about-art about-world" aria-hidden="true" focusable="false" viewBox="0 0 360 240">
      <path class="pg-corner" d="M8 20V8H20M340 8H352V20M352 220V232H340M20 232H8V220" />
      <path class="pg-link" d="M64 60 34 34M64 60 40 88M64 60 96 30M64 60 108 84M250 52 222 26M250 52 286 30M250 52 296 70M118 176 84 152M118 176 82 204M118 176 150 210M276 170 318 150M276 170 312 204M276 170 244 208M108 84 150 108" />
      <path class="pg-chain" d="M40 200 118 176 190 130 250 52 322 96" />
      <Node kind="company" x={34} y={34} r={5} /><Node kind="company" x={40} y={88} r={5} /><Node kind="person" x={96} y={30} r={4} /><Node kind="company" x={108} y={84} r={5} />
      <Node kind="holding" x={64} y={60} r={7} /><Node kind="company" x={222} y={26} r={5} /><Node kind="person" x={286} y={30} r={4} /><Node kind="company" x={296} y={70} r={5} />
      <Node kind="company" x={84} y={152} r={5} /><Node kind="person" x={82} y={204} r={4} /><Node kind="company" x={150} y={210} r={5} /><Node kind="company" x={150} y={108} r={5} />
      <Node kind="holding" x={276} y={170} r={7} /><Node kind="company" x={318} y={150} r={5} /><Node kind="company" x={312} y={204} r={5} /><Node kind="person" x={244} y={208} r={4} />
      <Node kind="person" x={40} y={200} lit r={7} /><Node kind="holding" x={118} y={176} lit r={8} /><Node kind="holding" x={190} y={130} lit r={8} />
      <Node kind="holding" x={250} y={52} lit r={8} /><Node kind="company" x={322} y={96} lit r={9} />
    </svg>
  );
}

/** One mark per count tile: a company ring, a person disc, an entity (a ring inside a dashed one) and a holding (two nodes and their link). */
export const TILE_ART: Record<'companies' | 'people' | 'entities' | 'holdings', () => JSX.Element> = {
  companies: () => <Node kind="company" x={16} y={16} r={9} lit />,
  people: () => <Node kind="person" x={16} y={16} r={9} lit />,
  entities: () => <><circle class="pg-ghost" cx={16} cy={16} r={13} /><Node kind="company" x={16} y={16} r={7} lit /></>,
  holdings: () => <><path class="pg-chain" d="M7 24 25 8" /><Node kind="person" x={7} y={24} r={4} lit /><Node kind="company" x={25} y={8} r={5} lit /></>,
};

/** One motif per pattern, in the order of strings.ts A.patterns.items. */
export const MOTIFS: readonly { id: string; draw: () => JSX.Element }[] = [
  { id: 'chain', draw: () => (
    <>
      <path class="pg-chain" d="M16 58 58 42 102 26 144 12" />
      <Node kind="person" x={16} y={58} lit /><Node kind="holding" x={58} y={42} lit /><Node kind="holding" x={102} y={26} lit /><Node kind="company" x={144} y={12} lit r={7} />
    </>
  ) },
  { id: 'loop', draw: () => (
    <>
      <path class="pg-link" d="M112 56 148 36" />
      <path class="pg-chain" d="M48 56 112 56 80 14Z" />
      <Node kind="holding" x={48} y={56} lit /><Node kind="holding" x={112} y={56} lit /><Node kind="holding" x={80} y={14} lit /><Node kind="company" x={148} y={36} />
    </>
  ) },
  { id: 'offshore', draw: () => (
    <>
      <path class="pg-border" d="M80 4V68" />
      <path class="pg-chain" d="M36 36H124" />
      <Node kind="holding" x={36} y={36} lit r={7} /><Node kind="company" x={124} y={36} r={7} />
    </>
  ) },
  { id: 'nominee', draw: () => (
    <>
      <circle class="pg-ghost" cx={22} cy={20} r={9} />
      <path class="pg-link" d="M22 20 40 40" />
      <path class="pg-chain" d="M40 40H124" />
      <Node kind="person" x={40} y={40} lit r={7} /><Node kind="company" x={124} y={40} r={7} />
    </>
  ) },
  { id: 'agent', draw: () => (
    <>
      <path class="pg-link" d="M80 36 30 14M80 36 28 52M80 36 68 66M80 36 112 64M80 36 134 44M80 36 124 10M80 36 76 6" />
      <Node kind="company" x={30} y={14} r={4} /><Node kind="company" x={28} y={52} r={4} /><Node kind="company" x={68} y={66} r={4} /><Node kind="company" x={112} y={64} r={4} />
      <Node kind="company" x={134} y={44} r={4} /><Node kind="company" x={124} y={10} r={4} /><Node kind="company" x={76} y={6} r={4} />
      <Node kind="holding" x={80} y={36} lit r={8} />
    </>
  ) },
];

/** The Relate file: a sheet with a folded corner and a small chain on it. */
export function FileArt() {
  return (
    <svg class="about-art about-file-icon" aria-hidden="true" focusable="false" viewBox="0 0 40 48">
      <path class="pg-sheet" d="M6 2H26L36 12V44a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
      <path class="pg-link" d="M26 2V12H36" />
      <path class="pg-chain" d="M12 36 20 26 28 32" />
      <Node kind="person" x={12} y={36} lit r={3} /><Node kind="holding" x={20} y={26} lit r={3.5} /><Node kind="company" x={28} y={32} lit r={3.5} />
    </svg>
  );
}

/** Bring your own data: the shape a file needs, a person and an entity that each point at a company. */
export function SchemaArt() {
  return (
    <svg class="about-art about-schema" aria-hidden="true" focusable="false" viewBox="0 0 160 56">
      <path class="pg-chain" d="M24 14 80 28M24 44 80 28M80 28H136" />
      <Node kind="person" x={24} y={14} lit r={7} /><Node kind="holding" x={24} y={44} lit r={7} /><Node kind="holding" x={80} y={28} lit r={8} /><Node kind="company" x={136} y={28} lit r={8} />
    </svg>
  );
}

/** How it was built: two sheets, the two documents the section links. */
export function DocsArt() {
  return (
    <svg class="about-art about-docs" aria-hidden="true" focusable="false" viewBox="0 0 72 48">
      <path class="pg-sheet" d="M30 6H52L62 16V42a2 2 0 0 1-2 2H30a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" />
      <path class="pg-sheet" d="M12 2H34L44 12V38a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
      <path class="pg-link" d="M34 2V12H44M17 20H36M17 26H36M17 32H28" />
    </svg>
  );
}
