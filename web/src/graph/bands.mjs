// Share bands to basis-point ranges (DN 17.1.2, the wording of the PSC conditions). One source for the build script and the
// graph logic. Plain .mjs on purpose: scripts/build-data.mjs runs under node with no compile step.

/** [lo, hi] in basis points (10000 = 100 percent) per band of the snapshot vocabulary. */
export const BAND_INTERVALS = Object.freeze({
  shares_25_50: [2501, 5000],
  votes_25_50: [2501, 5000],
  shares_50_75: [5001, 7499],
  votes_50_75: [5001, 7499],
  shares_75_100: [7500, 10000],
  votes_75_100: [7500, 10000],
  // overseas entities file only "more than 25 percent": low 25 exclusive, high unknown (contracts/snapshot.schema.json, snapshot.py)
  shares_more_than_25: [2501, 10000],
  votes_more_than_25: [2501, 10000],
  appoints_directors: [5001, 10000],
  significant_influence: [0, 2500],
  other: [0, 2500],
});

/** More than 50 percent: a majority hop. */
export const MAJORITY_MIN_BP = 5001;

/** Element-wise maximum over the bands of one edge. No known band gives [0, 2500]. */
export function edgeInterval(bands) {
  let lo = 0;
  let hi = 0;
  let known = false;
  for (const b of bands ?? []) {
    const iv = BAND_INTERVALS[b] ?? BAND_INTERVALS.other;
    known = true;
    lo = Math.max(lo, iv[0]);
    hi = Math.max(hi, iv[1]);
  }
  return known ? [lo, hi] : [0, 2500];
}

const SHARE_VOTE = /^(shares|votes)_/;
/** The wordings of ui_text.json that name a share range, with the range each one stands for. Narrowest first. */
const SHARE_WORDS = [
  ['75_100', 7500, 10000],
  ['50_75', 5001, 7499],
  ['25_50', 2501, 5000],
  ['more_than_25', 2501, 10000],
];

/**
 * The owner-approved wording (contracts/ui_text.json `bands`) of an edge. The words come from the share or vote bands when the
 * edge has any: the narrowest wording whose range holds the element-wise maximum of those bands (a mix with a "more than 25
 * percent" band reads "more than 25 percent", which is true and never stronger than the filing). A right (appoint directors,
 * significant influence) held on top of shares is added after it, so neither is lost. `lo` and `hi` are the edge range.
 */
export function bandText(lo, hi, bands, words) {
  const list = bands ?? [];
  const rights = [];
  if (list.includes('appoints_directors')) rights.push(words.appoints_directors);
  if (list.includes('significant_influence')) rights.push(words.significant_influence);
  const share = list.filter((b) => SHARE_VOTE.test(b) && BAND_INTERVALS[b]);
  if (share.length > 0) {
    let slo = 0;
    let shi = 0;
    for (const b of share) {
      slo = Math.max(slo, BAND_INTERVALS[b][0]);
      shi = Math.max(shi, BAND_INTERVALS[b][1]);
    }
    const hit = SHARE_WORDS.find(([, a, z]) => slo >= a && shi <= z) ?? SHARE_WORDS[3];
    return [words[hit[0]], ...rights].join('; ');
  }
  if (rights.length > 0) return rights.join('; ');
  // no named band: the range alone decides (an edge that carries only a lo and hi)
  if (lo >= 7500) return words['75_100'];
  if (lo >= 5001 && hi <= 7499) return words['50_75'];
  if (lo >= 5001) return words.appoints_directors;
  if (lo >= 2501) return words['25_50'];
  return words.other;
}

/** Whole percent text for an effective range, for example "between 18 and 50 percent" (integer maths, no float). */
export function rangeText(lo, hi, words) {
  return words.range.replace('{lo}', String(Math.floor(lo / 100))).replace('{hi}', String(Math.floor(hi / 100)));
}
