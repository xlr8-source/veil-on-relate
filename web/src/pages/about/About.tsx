// About the data (owner #694: a product page, not a text file). A hero with a drawn sample of the invented world, the four counts as tiles
// with the graph's own marks, one drawn motif per pattern, the Relate file as a file card with its open command in the terminal block
// (owner #695), the starter schema, and how it was built. Every figure comes from the site facts; every drawing is decoration.
import { BYOD_DATA, SITE_FACTS, type ByodData } from 'virtual:site-facts';
import { Terminal } from '../how/Terminal';
import { P } from '../shared/strings';
import { DocsArt, FileArt, MOTIFS, TILE_ART, WorldArt } from './art';
import { Byod } from './Byod';
import { A } from './strings';

const number = new Intl.NumberFormat('en');
const megabytes = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export function About({ byod = BYOD_DATA }: { byod?: ByodData | null }) {
  const { counts, demoFile, docs, makeTargets } = SITE_FACTS;
  const size = A.download.size
    .replace('{mb}', megabytes.format(demoFile.bytes / 1_000_000))
    .replace('{bytes}', number.format(demoFile.bytes));

  return (
    <main className="shell-main info-page about-page" data-route="about">
      <section class="page-section" data-section="world">
        <div class="info-hero">
          <div class="info-hero-copy">
            <p class="info-kicker">{A.world.kicker}</p>
            <h1 class="info-hero-title">{A.world.title}</h1>
            <p class="page-section-lead">{P.data_label.long}</p>
          </div>
          <WorldArt />
        </div>
        <ul class="about-facts">
          {A.world.detail.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>

      <section class="page-section" data-section="tiles">
        <ul class="info-tiles">
          {(Object.keys(A.tiles) as (keyof typeof A.tiles)[]).map((key) => {
            const Mark = TILE_ART[key];
            return (
              <li key={key} data-tile={key}>
                <svg class="about-art about-tile-mark" aria-hidden="true" focusable="false" viewBox="0 0 32 32"><Mark /></svg>
                <span class="info-tile-value" data-value={key}>{number.format(counts[key])}</span>
                <span class="info-tile-label">{A.tiles[key]}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section class="page-section" data-section="patterns">
        <h2 class="page-section-title">{A.patterns.title}</h2>
        <dl class="about-patterns">
          {A.patterns.items.map(([term, detail], i) => {
            const motif = MOTIFS[i]!;
            return (
              <div key={term} class="about-pattern" data-motif={motif.id}>
                <dt>
                  <svg class="about-art about-motif" aria-hidden="true" focusable="false" viewBox="0 0 160 72">{motif.draw()}</svg>
                  {term}
                </dt>
                <dd>{detail}</dd>
              </div>
            );
          })}
        </dl>
        {makeTargets.includes('insights-check') && <p class="about-more"><a class="page-link" href="#/insights">{A.patterns.insights}</a></p>}
      </section>

      <section class="page-section" data-section="download">
        <h2 class="page-section-title">{A.download.title}</h2>
        <div class="about-download">
          <div class="about-download-file">
            <a class="about-file" href={demoFile.url} download>
              <FileArt />
              <span class="about-file-text">
                <code class="about-file-name" data-value="demo-name">{demoFile.name}</code>
                <code class="about-file-size" data-value="demo-size">{size}</code>
              </span>
            </a>
            <p class="about-sha"><span class="about-sha-label">{A.download.sha}</span>{' '}<code data-value="demo-sha">{demoFile.sha256}</code></p>
          </div>
          <div class="about-download-run">
            <Terminal title={A.download.where} rows={[{ command: `relate --database ${demoFile.name} --read-only`, detail: A.download.open }]} />
            <p>{A.download.verify}</p>
          </div>
        </div>
      </section>

      {byod && <Byod data={byod} showOwnData={makeTargets.includes('pack')} />}

      {docs.disclosure && docs.aiUse && (
        <section class="page-section" data-section="disclosure">
          <h2 class="page-section-title">{A.disclosure.title}</h2>
          <div class="about-built">
            <DocsArt />
            <div class="about-built-copy">
              <p>{A.disclosure.contest}</p>
              <p>{A.disclosure.origins}</p>
              {/* owner #1016: the UI links to no file in the repository, so the two docs are plain paths in code style */}
              <p>{A.disclosure.tools}{' '}<code>docs/DISCLOSURE.md</code>{' and '}
                <code>docs/AI-USE.md</code>.</p>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
