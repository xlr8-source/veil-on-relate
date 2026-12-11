// Test helpers (never imported by the app): tiny chips and edges for invented graphs.
import type { EdgeChip, NodeChip } from '../../contracts/ui';

export function chip(id: string, text = id): NodeChip {
  const label = id.startsWith('c:') ? 'Company' : id.startsWith('e:') ? 'Entity' : 'Person';
  return { id, label, text, sub: null, badge: null };
}

export function edge(id: string, src: string, dst: string, lo: number | null = null, hi: number | null = null): EdgeChip {
  const type = id.startsWith('o:') ? 'OFFICER_OF' : 'CONTROLS';
  return { id, type, src, dst, lo, hi, text: null };
}
