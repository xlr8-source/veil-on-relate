// OWNER-1025 (owner #1025): after a reload that left a case unsaved, a small bar at the top of the side panel offers the three things to do with it: bring it back, keep it as a case, let it go.
import { L } from '../pages/shared/layoutStrings';
import './unsavedBar.css';

const W = L.unsaved;

export function UnsavedBar({ onRestore, onSave, onDiscard }: { onRestore(): void; onSave(): void; onDiscard(): void }) {
  return (
    <section class="explore-unsaved" data-explore="unsaved" aria-label={W.label}>
      <p class="explore-unsaved-text">{W.had}</p>
      <div class="explore-unsaved-actions">
        <button type="button" class="explore-unsaved-btn" data-primary="" data-control="unsaved-restore" onClick={onRestore}>{W.restore}</button>
        <button type="button" class="explore-unsaved-btn" data-control="unsaved-save" onClick={onSave}>{W.save}</button>
        <button type="button" class="explore-unsaved-btn" data-control="unsaved-discard" onClick={onDiscard}>{W.discard}</button>
      </div>
    </section>
  );
}
