import { describe, expect, it, vi } from 'vitest';
import { P } from '../pages/shared/strings';
import { openFooter } from './footerRig';

vi.hoisted(() => { (globalThis as { __TARGET__?: string }).__TARGET__ = 'local'; });

describe('the global data label in a local build', () => {
  it('does not change with the data door', async () => {
    for (const door of ['local', 'fixture', 'never'] as const) {
      const { label, download, close } = await openFooter(door);
      try {
        expect(label).toBe(P.data_label.short);
        expect(download).toContain('About the data');
      } finally { await close(); }
    }
  });
});
