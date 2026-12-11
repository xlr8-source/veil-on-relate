// Which section the jump bar marks as current (the owner-approved behaviour of the stills, nav.js). Pure: the boxes are where each section sits on the screen now.
export interface Box { top: number; bottom: number }

/**
 * Where the reading of each box ends. A box that shares its top edge with others (the tiles of one row) cannot be told apart by where it sits, so the row is read one tile after the other: its
 * height is shared out between its tiles, a share each, first to last. Every other box ends at its own bottom.
 */
function readingEnds(boxes: readonly Box[]): number[] {
  const ends: number[] = [];
  for (let first = 0; first < boxes.length;) {
    const top = boxes[first]!.top;
    let end = boxes[first]!.bottom;
    let next = first + 1;
    while (next < boxes.length && Math.abs(boxes[next]!.top - top) < 1) { end = Math.max(end, boxes[next]!.bottom); next++; }
    for (let i = first; i < next; i++) ends.push(next - first > 1 ? top + ((i - first + 1) * (end - top)) / (next - first) : boxes[i]!.bottom);
    first = next;
  }
  return ends;
}

/**
 * `line` is the reading line, just under the stuck bar. The marked section is the first one whose reading has not yet scrolled up past the line. A clicked section (`picked`, or -1) keeps the
 * mark while it is open in the row being read (the tiles of one row share a top, and the page cannot always scroll a clicked tile to the line), and at the end of the page, where the page cannot
 * scroll any further. At the very end of the page the last section is marked, unless one was clicked.
 */
export function activeSection(boxes: readonly Box[], line: number, picked: number, atEnd: boolean): number {
  const ends = readingEnds(boxes);
  const open: { i: number; top: number }[] = [];
  boxes.forEach((b, i) => { if (ends[i]! > line) open.push({ i, top: b.top }); });
  let next = open.length ? open[0]!.i : boxes.length - 1;
  if (picked >= 0 && (atEnd || open.some((o) => o.i === picked && Math.abs(o.top - open[0]!.top) < 1))) next = picked;
  if (atEnd && picked < 0) next = boxes.length - 1;
  return next;
}
