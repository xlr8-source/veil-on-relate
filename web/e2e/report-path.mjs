import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export async function checkReport(page, { id, kind, live, pathSelected = false }) {
  const report = page.locator(`[data-report][data-subject="${id}"][data-kind="${kind}"]`);
  const opener = page.locator('[data-control="sheet-open"]');
  if (await opener.isVisible() && await opener.getAttribute('aria-expanded') === 'false') await opener.click();
  await report.waitFor({ timeout: 60_000 });
  if (live) await report.locator('[data-report-live]').waitFor({ timeout: 90_000 });
  await page.locator(`[data-report][data-subject="${id}"][data-settled="true"]`).waitFor({ timeout: 45_000 });
  assert.equal(await report.locator('[data-data-label="tag"]').textContent(), 'Fictional data');
  assert.equal(await report.locator('[data-status="error"], [data-status="refused"]').count(), 0);
  if (live) {
    assert.ok(Number(await report.locator('[data-report-live]').getAttribute('data-report-live')) > 0);
    assert.match(await report.locator('[data-report-live]').getAttribute('data-read-mode'), /^ro_(built|cached)$/);
    const pending = await report.locator('[data-status="waiting"]').evaluateAll(nodes => nodes.map(node => node.dataset.reportSection));
    assert.deepEqual(pending, kind === 'company' && !pathSelected ? ['C11'] : []);
  } else {
    assert.equal(await report.locator('[data-report-live]').count(), 0);
    assert.match(await report.innerText(), /Waits for Relate|snapshot facts|Choose another company/);
  }
  return report;
}

export async function checkWorldDownload(page, metadata) {
  const link = page.locator('[data-footer-link="world-download"]');
  const href = await link.getAttribute('href');
  assert.equal(href, `/data/demo/${metadata.file}`);
  assert.notEqual(await link.getAttribute('download'), null);
  const response = await page.request.get(new URL(href, page.url()).href, { maxRedirects: 0 });
  assert.equal(response.status(), 200);
  const body = await response.body();
  assert.equal(body.length, metadata.bytes);
  assert.equal(createHash('sha256').update(body).digest('hex'), metadata.sha256);
}
