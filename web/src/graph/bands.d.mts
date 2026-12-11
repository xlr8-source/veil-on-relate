export const BAND_INTERVALS: Readonly<Record<string, readonly [number, number]>>;
export const MAJORITY_MIN_BP: number;
export function edgeInterval(bands: readonly string[] | null | undefined): [number, number];
export function bandText(lo: number, hi: number, bands: readonly string[] | null | undefined, words: Record<string, string>): string;
export function rangeText(lo: number, hi: number, words: Record<string, string>): string;
