// The source, licence and corrections lines of the footer, and the data notice. The shell's footer (app/shell.tsx) draws these above the
// brand credit it already had. The corrections line and its private report link are drawn only when the repository address is set
// (config.ts PUBLIC_REPO, a repository, not the account): no invented address, and no sentence that points at a missing link (ruling R4; the line returns at G6).
import uiText from '../../../../contracts/ui_text.json';
import { useByod } from '../../byod/loaded';
import { BYOD } from '../../byod/strings';
import { hrefFor } from '../../app/router';
import { PUBLIC_REPO } from './config';
import { DownloadLink } from './DownloadLink';
import { P } from './strings';

/** The private report link from the contract with the repository address filled in, or null while there is no address. */
export function correctionsHref(repoUrl: string | null): string | null {
  if (!repoUrl) return null;
  return uiText.corrections_link.replace('{repo_url}', repoUrl.replace(/\/+$/, ''));
}

/** The Fictional data line shows only while the demo is loaded (Orbit ruling 3): with the visitor's own file open, every page's footer names the file instead. */
export function SourceLines({ repoUrl = PUBLIC_REPO }: { repoUrl?: string | null }) {
  const href = correctionsHref(repoUrl);
  const file = useByod().loaded?.name;
  return (
    <div class="page-footer" data-footer="lines">
      {file === undefined ? <p data-footer="data-label">{P.data_label.short}</p> : <p data-footer="data-label" title={file}>{BYOD.dataLine(file)}</p>}
      <p><a class="page-link" data-footer-link="about" href={hrefFor('about')}>About the data</a></p>
      <p><DownloadLink /></p>
      <p><a class="page-link" href="/data/demo/relate-demo.rl" download>Download the Relate database (.rl)</a></p>
      {href ? (
        <p data-footer="corrections">
          {P.footer.corrections}{' '}
          <a class="page-link" data-footer-link="report" href={href} rel="noopener noreferrer">{P.footer.reportLink}</a>
        </p>
      ) : null}
    </div>
  );
}
