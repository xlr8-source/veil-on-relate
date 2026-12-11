import type { ByodData } from 'virtual:site-facts';
import { H } from '../how/strings';
import { Terminal } from '../how/Terminal';
import { SchemaArt } from './art';
import { A } from './strings';

const number = new Intl.NumberFormat('en');
const B = A.byod;
const ownFile = 'your-file.rl';

function SchemaTable({ title, properties, ends }: {
  title: string;
  properties: readonly string[];
  ends?: { from: readonly string[]; to: readonly string[] };
}) {
  return (
    <table class="info-schema">
      <caption><code>{title}</code></caption>
      <tbody>
        {ends && <>
          <tr><th scope="row">{B.from}</th><td><code>{ends.from.join(', ')}</code></td></tr>
          <tr><th scope="row">{B.to}</th><td><code>{ends.to.join(', ')}</code></td></tr>
        </>}
        <tr><th scope="row">{B.properties}</th><td><code>{properties.join(', ')}</code></td></tr>
      </tbody>
    </table>
  );
}

export function Byod({ data, showOwnData }: { data: ByodData; showOwnData: boolean }) {
  const { schema, starter } = data;
  return (
    <section class="page-section" data-section="byod">
      <div class="about-byod-head">
        <div>
          <h2 class="page-section-title">{B.title}</h2>
          <p>{B.detail}</p>
        </div>
        <SchemaArt />
      </div>
      <ul class="info-downloads">
        <li><a class="page-link" href={`/data/starter/${starter.rl.file}`} download><code>{starter.rl.file}</code></a>{' '}
          <code data-value="starter-size">{B.size.replace('{bytes}', number.format(starter.rl.bytes))}</code></li>
        <li><a class="page-link" href={`/data/starter/${starter.cypher.file}`} download><code>{starter.cypher.file}</code></a></li>
      </ul>
      <div class="info-schema-list">
        {Object.entries(schema.labels).map(([label, properties]) => <SchemaTable key={label} title={label} properties={properties} />)}
        <SchemaTable title={schema.meta.label} properties={schema.meta.keys} />
        {Object.entries(schema.links).map(([type, link]) => <SchemaTable key={type} title={type} properties={link.keys} ends={link} />)}
      </div>
      {showOwnData && <div class="about-own">
        <Terminal title={H.runs.where} rows={[
          { command: `make pack DB=${ownFile}`, detail: `${B.pack} Replace ${ownFile} with the path to your database.` },
        ]} />
        <div class="about-own-copy">
          <p>{B.switchData.replace('{open}', B.open).replace('{back}', B.back)}</p>
          <p>{B.privacy}</p>
        </div>
      </div>}
    </section>
  );
}
