// The one phone breakpoint of the graph: graph.css writes the same value in its phone block (a test holds the two together). Above it the
// page and the graph keep their desktop and tablet layouts. Exported once so the Explore page asks the same question.
import { useEffect, useState } from 'preact/hooks';

export const PHONE_MQ = '(max-width: 40rem)';

/** The part of a MediaQueryList the watcher needs (a test passes a plain object). */
export interface QueryLike {
  matches: boolean;
  addEventListener(type: 'change', fn: (e: { matches: boolean }) => void): void;
  removeEventListener(type: 'change', fn: (e: { matches: boolean }) => void): void;
}

/** Calls `onChange` whenever the query starts or stops matching; returns the function that stops listening. */
export function watchQuery(mq: QueryLike, onChange: (matches: boolean) => void): () => void {
  const fn = (e: { matches: boolean }) => onChange(e.matches);
  mq.addEventListener('change', fn);
  return () => mq.removeEventListener('change', fn);
}

/** True while the page is phone-wide. False where there is no matchMedia (the server render, the node tests). */
export function usePhoneQuery(): boolean {
  const [phone, setPhone] = useState(() => (typeof matchMedia === 'function' ? matchMedia(PHONE_MQ).matches : false));
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(PHONE_MQ);
    setPhone(mq.matches);
    return watchQuery(mq, setPhone);
  }, []);
  return phone;
}
