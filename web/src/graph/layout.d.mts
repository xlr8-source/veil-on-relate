export function fnv1a(text: string): number;
export function computeLayout(
  ids: readonly string[],
  pairs: readonly (readonly [string, string])[],
  opts?: { iterations?: number; extent?: number; scalingRatio?: number; gravity?: number },
): Record<string, [number, number]>;
export function layoutSha(layout: Record<string, readonly [number, number]>): string;
