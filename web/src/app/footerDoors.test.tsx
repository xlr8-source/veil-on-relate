import { describe, expect, it } from 'vitest';
import { P } from '../pages/shared/strings';
import { openFooter } from './footerRig';

describe('the global data label', () => {
  for (const door of ['fixture', 'local', 'site', 'never'] as const) {
    it(`door ${door}: footer disclosure and the About the data link are always present`, async () => {
      const { label, download, downloadHref, close } = await openFooter(door);
      try {
        expect(label).toBe(P.data_label.short);
        expect(download).toContain('About the data');
        expect(downloadHref).toBe('#/about'); // the in-app About page, not the raw README.txt (#953)
      } finally { await close(); }
    });
  }
});
