import { describe, expect, it } from 'vitest';
import { datasetHref, parseDataset, withDataset } from './datasets';

describe('the single shipped dataset', () => {
  it('ignores retired dataset query values', () => {
    for (const q of [undefined, null, '', 'uk', 'DEMO', 'demo ', 'demo2', 'tiny', 'real', '0']) expect(parseDataset(q), String(q)).toBe('demo');
  });
  it('has one Explore address and strips stale data parameters', () => {
    expect(datasetHref('demo')).toBe('#/explore');
    expect(withDataset('#/explore?mode=relate&data=uk', 'demo', 'demo')).toBe('#/explore?mode=relate');
    expect(withDataset('#/explore?ask=Who+controls+it%3F', 'demo', 'demo')).toBe('#/explore?ask=Who+controls+it%3F');
  });
});
