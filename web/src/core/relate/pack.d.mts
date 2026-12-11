export type PackLabel = 'Company' | 'Entity' | 'Person' | 'CONTROLS' | 'MAYBE_SAME' | 'OFFICER_OF';
export type PackDataset = 'uk' | 'demo';
export interface PackCaps { rawBytes: number; gzBytes: number; fileBytes: number }
export interface PackManifest { counts: { nodes: Record<string, number>; rels: Record<string, number> } }

export const TAB_DROP: Readonly<Record<'Company' | 'Entity' | 'Person' | 'CONTROLS', readonly string[]>>;
export const CAPS: Readonly<PackCaps>;
export const NODE_LABELS: string[];
export const REL_TYPES: string[];
export const FORMAT: 'ubograph-tab-store/1';
export const DATASETS: PackDataset[];

export class PackError extends Error {}

export function loadKeys(repoRoot: string): Record<PackLabel | 'Meta', string[]>;
export function projectionKeys(repoRoot: string): Record<PackLabel | 'Meta', string[]>;
export function checkPack(lines: [string, Record<string, unknown>][], manifest: PackManifest): void;

export interface BuildOptions { snapshotDir: string; dataset: PackDataset; repoRoot: string; caps?: Partial<PackCaps> }
export interface BuiltPack {
  raw: Buffer;
  gz: Buffer;
  descriptor: {
    format: 'ubograph-tab-store/1'; dataset: PackDataset; manifest_sha256: string; created_at: string; relate: string;
    pack: { path: string; raw_sha256: string; raw_bytes: number; gz_bytes: number };
    counts: { nodes: Record<string, number>; rels: Record<string, number> };
    dropped: Record<string, string[]>;
  };
  descriptorText: string;
}
export function buildPack(o: BuildOptions): BuiltPack;
export function writePack(outDir: string, built: BuiltPack): void;
export function buildTabStore(o: BuildOptions & { outDir: string; verify: (snapshotDir: string) => void }): BuiltPack;
