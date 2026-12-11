import type { ComponentChildren } from 'preact';

/** A titled block of a page. `id` is the data-section hook the tests and the anchor links read. */
export function Section({ id, title, lead, children, class: cls = '' }: { id: string; title: string; lead?: string; children?: ComponentChildren; class?: string }) {
  const heading = `section-${id}`;
  return (
    <section class={`page-section ${cls}`.trim()} data-section={id} aria-labelledby={heading}>
      <h2 class="page-section-title" id={heading}>{title}</h2>
      {lead ? <p class="page-section-lead">{lead}</p> : null}
      {children}
    </section>
  );
}
