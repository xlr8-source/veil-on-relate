import { download } from '../../../public/data/demo/meta.json';

export function DownloadLink() {
  const size = new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(download.bytes / 1024 ** 2);
  return <a class="page-link" data-footer-link="world-download" href={`/data/demo/${download.file}`} download>Download the fictional data ({size} MiB ZIP)</a>;
}
