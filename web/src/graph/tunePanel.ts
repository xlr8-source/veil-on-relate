// Dev only (owner #923): with `tune` in the page address (…/#/explore?tune) sliders set the library numbers (TUNE in physics.ts) live, from the next drag,
// so the owner's hand can set the feel; "copy numbers" puts them on the clipboard. Loaded only through a dynamic import behind that flag
// (sigmaRenderer.ts), so a normal page and the gate's stills never show it.
import { TUNE } from './physics';

const KNOBS: [keyof typeof TUNE, string, number, number, number][] = [
  ['linkDistance', 'link distance (small view), px', 10, 200, 5],
  ['bigLinkDistance', 'link distance (1k view), px', 5, 120, 1],
  ['linkStrength', "link strength (x d3's default)", 0.1, 2, 0.05],
  ['chargeStrength', 'charge strength', -200, 0, 5],
  ['velocityDecay', 'velocity decay', 0.1, 0.95, 0.05],
];

export function mountTune(doc: Document = document): void {
  if (doc.getElementById('graph-tune')) return;
  const box = doc.createElement('div');
  box.id = 'graph-tune';
  box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#fff;border:1px solid #ccd;border-radius:8px;padding:8px 10px;font:12px system-ui;color:#223;box-shadow:0 2px 8px #0002';
  for (const [key, label, min, max, step] of KNOBS) {
    const row = doc.createElement('label');
    row.style.cssText = 'display:grid;grid-template-columns:190px 120px 36px;align-items:center;gap:6px';
    const input = doc.createElement('input'), value = doc.createElement('span');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(TUNE[key]) });
    value.textContent = String(TUNE[key]);
    input.addEventListener('input', () => { TUNE[key] = Number(input.value); value.textContent = input.value; });
    row.append(label, input, value);
    box.append(row);
  }
  const copy = doc.createElement('button');
  copy.textContent = 'copy numbers';
  copy.addEventListener('click', () => { void navigator.clipboard?.writeText(JSON.stringify(TUNE)); copy.textContent = 'copied'; });
  box.append(copy);
  doc.body.append(box);
}
