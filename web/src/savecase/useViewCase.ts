// The graph's side of Save case: it publishes the size step and the pinned company card to the bridge, and takes a case's view part once a case's
// worked example has been accepted (or it had none) and the graph's data is in. What the graph does not have, or does not offer here, is dropped.
import { useEffect } from 'preact/hooks';
import { offeredSteps } from '../graph/largeSteps';
import type { GraphIndex } from '../graph/logic';
import type { SizeStep } from '../graph/sizes';
import type { GraphView } from '../graph/types';
import { caseBridge, useBridge, useCaseStore } from './bridge';
import { checkView, viewPart } from './parts';

export function useViewCase(
  view: { current: GraphView | null }, index: GraphIndex | null, step: SizeStep, pinned: { id: string; label: string } | null, pin: (id: string) => void,
): void {
  useBridge();
  useEffect(() => { caseBridge.setView(viewPart(step, pinned)); }, [step, pinned?.id, pinned?.label]);
  useEffect(() => () => caseBridge.setView(null), []);

  const waiting = caseBridge.pendingView(useCaseStore());
  useEffect(() => {
    const v = view.current;
    if (!waiting || !index || !v) return;
    const plan = checkView(waiting, { current: v.getSize(), steps: offeredSteps(), isCompany: (id) => index.nodes.get(id)?.label === 'Company' });
    if (plan.size) v.setSize(plan.size);
    if (plan.pin) pin(plan.pin);
    caseBridge.acceptView();
  }, [waiting, index]);
}
