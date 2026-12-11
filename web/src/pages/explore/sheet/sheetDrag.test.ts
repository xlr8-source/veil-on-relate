// P1b: the drag controller (pure): slop, finger-follow with the rubber band, release by the snap rule. The DOM glue only feeds it points.
import { describe, expect, it } from 'vitest';
import { createDrag } from './sheetDrag';

const H = { half: 422, full: 796 };
function rig(from: 'half' | 'full' = 'half', startDir: 'any' | 'down' = 'any') {
  const moves: number[] = [];
  const ends: { snap: string; p: number }[] = [];
  const d = createDrag({ from, heights: () => H, startDir, onMove: (p) => moves.push(p), onEnd: (snap, p) => ends.push({ snap, p }) });
  return { d, moves, ends };
}

describe('createDrag', () => {
  it('up to 8 px is a tap: no move, release reports a tap and ends nothing', () => {
    const r = rig();
    r.d.down(0, 500, 0);
    expect(r.d.move(0, 506, 16)).toBe('idle');
    expect(r.d.up(32)).toBe('tap');
    expect(r.moves).toEqual([]);
    expect(r.ends).toEqual([]);
  });
  it('past the slop the sheet follows the finger from where the slop was crossed (no jump)', () => {
    const r = rig();
    r.d.down(0, 500, 0);
    expect(r.d.move(0, 510, 16)).toBe('drag'); // crossed here: p stays at half
    expect(r.moves).toEqual([422]);
    r.d.move(0, 470, 32); // 40 px up from the crossing
    expect(r.moves.at(-1)).toBe(462);
  });
  it('past full the sheet follows at 0.3', () => {
    const r = rig('full');
    r.d.down(0, 500, 0);
    r.d.move(0, 480, 16);
    r.d.move(0, 380, 32); // 100 px up from the crossing at 480
    expect(r.moves.at(-1)).toBeCloseTo(796 + 30);
  });
  it('a slow slide up from half past the middle ends at full; a fling down from half ends closed', () => {
    const slow = rig();
    slow.d.down(0, 700, 0);
    slow.d.move(0, 690, 200);
    slow.d.move(0, 450, 700);
    slow.d.move(0, 450, 1200);
    expect(slow.d.up(1200)).toBe('release');
    expect(slow.ends).toEqual([{ snap: 'full', p: 662 }]);
    const fling = rig();
    fling.d.down(0, 400, 0);
    fling.d.move(0, 410, 16);
    fling.d.move(0, 470, 50);
    fling.d.move(0, 540, 80);
    fling.d.up(90);
    expect(fling.ends[0]!.snap).toBe('closed');
  });
  it('a fling down from full goes to half, not closed', () => {
    const r = rig('full');
    r.d.down(0, 100, 0);
    r.d.move(0, 110, 20);
    r.d.move(0, 200, 60);
    r.d.move(0, 260, 90);
    r.d.up(95);
    expect(r.ends[0]!.snap).toBe('half');
  });
  it('a sideways move is never a drag', () => {
    const r = rig();
    r.d.down(100, 500, 0);
    expect(r.d.move(150, 505, 16)).toBe('idle');
    r.d.up(30);
    expect(r.ends).toEqual([]);
  });
  it('body mode (startDir down): an upward start is rejected for the whole gesture, so the thread scrolls', () => {
    const r = rig('half', 'down');
    r.d.down(0, 500, 0);
    expect(r.d.move(0, 480, 16)).toBe('rejected');
    expect(r.d.move(0, 560, 32)).toBe('rejected'); // even when the finger comes back down
    expect(r.d.up(40)).toBe('tap');
    expect(r.moves).toEqual([]);
  });
  it('body mode: a downward start drags', () => {
    const r = rig('half', 'down');
    r.d.down(0, 400, 0);
    expect(r.d.move(0, 420, 16)).toBe('drag');
  });
  it('cancel drops the gesture without ending it at a snap... it settles on the snap nearest', () => {
    const r = rig();
    r.d.down(0, 500, 0);
    r.d.move(0, 520, 16);
    r.d.move(0, 530, 400);
    r.d.cancel(420);
    expect(r.ends.length).toBe(1);
  });
});
