// The data notice and the corrections line of the analytics pages (PAGES-P2u). Every sentence is read from ui_text.json by key.
// Note for the page builders: `analytics.data_notice_snapshot` already ends with the correction sentence, so a page that shows the snapshot
// notice does not also show CorrectionsLine. The demo notice is invented data and has no corrections line either (arch D10).
// The rule for a page: show DataNotice only, never CorrectionsLine under it.
import uiText from '../../../../../contracts/ui_text.json';
import { PUBLIC_REPO } from '../config';
import { correctionsHref } from '../footer';
import { P } from '../strings';
import './analytics.css';

export type DataNoticeProps =
  /** `companies` is the dataset meta's count (insights counts.companies), read at build time by the page. It is never typed here (Orbit P1-SIZE). */
  | { kind: 'snapshot'; companies: number; pscDate: string; companiesDate: string }
  | { kind: 'demo' };

export function DataNotice(props: DataNoticeProps) {
  const text = props.kind === 'snapshot' ? P.data_label.long : P.data_label.short;
  return <p class="ab-notice" role="note" data-notice={props.kind}>{text}</p>;
}

/** The contract's corrections line. The private report link follows only when the repository address is known (config.ts). */
export function CorrectionsLine({ repoUrl = PUBLIC_REPO }: { repoUrl?: string | null }) {
  const href = correctionsHref(repoUrl);
  return (
    <p class="ab-corrections" data-notice="corrections">
      {uiText.corrections_line}
      {href ? <>{' '}<a class="page-link" href={href} rel="noopener noreferrer">{P.footer.reportLink}</a></> : null}
    </p>
  );
}
