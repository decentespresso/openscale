const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');

const assets = path.resolve(__dirname, '../plugins/default-web-apps/assets');
const origin = 'http://127.0.0.1';

async function exportData(page, format) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export' + format).click()
  ]);
  return fs.readFile(await download.path(), 'utf8');
}

async function testHistory(browser) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(Weigh_Save|shared)\/(modules\/)?[\w-]+\.(html|css|js)$/.test(url.pathname)) {
      return route.abort();
    }
    return route.fulfill({ path: path.join(assets, url.pathname) });
  });
  await page.addInitScript(() => {
    window.WebSocket = class extends EventTarget {
      constructor(url) {
        super();
        if (url !== 'ws://127.0.0.1/snapshot') throw new Error(url);
        window.snapshot = grams => this.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ grams, ms: Date.now() })
        }));
        queueMicrotask(() => this.dispatchEvent(new Event('open')));
      }
    };
  });
  await page.goto(origin + '/Weigh_Save/weigh_save.html');
  const table = page.locator('#weightReadings table');
  assert.equal(await table.isVisible(), false);
  assert.equal(await page.locator('#exportCSV').isDisabled(), true);
  assert.equal(await page.locator('#exportJSON').isDisabled(), true);
  await page.getByRole('button', { name: 'Start' }).click();

  const count = 1000;
  const result = await page.evaluate(n => {
    let now = Date.now();
    window.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    const history = document.querySelector('#weightReadings');
    let firstRow;
    const start = performance.now();
    for (let i = 1; i <= n; i++) {
      now += 1000;
      window.snapshot(i);
      if (i === 1) firstRow = history.querySelector('tbody tr');
      void history.scrollHeight;
    }
    const elapsed = performance.now() - start;
    const rows = [...history.querySelectorAll('tbody tr')];
    return {
      elapsed,
      retained: firstRow === rows.at(-1),
      cells: rows.map(row => [...row.cells].map(cell => cell.textContent))
    };
  }, count);
  console.log(`${count} readings including layout: ${result.elapsed.toFixed(1)} ms`);
  assert.equal(result.retained, true, 'History rebuilt an existing row');
  assert.equal(result.cells.length, count);
  assert.equal(await table.isVisible(), true);
  const { readings } = JSON.parse(await exportData(page, 'JSON'));
  const csv = (await exportData(page, 'CSV')).split('\n');
  assert.equal(readings.length, count);
  assert.equal(csv.length, count + 1);
  for (const [i, reading] of readings.entries()) {
    assert.equal(reading.readings, i + 1);
    assert.equal(reading.weight, (i + 1).toFixed(1));
    assert.equal(reading.rate, i === 0 ? '0.0' : '1.0');
    assert.deepEqual(result.cells[count - 1 - i], [
      String(i + 1), reading.weight + 'g', reading.rate + 'g/s', reading.timestamp
    ]);
    assert.equal(csv[i + 1], `"${reading.timestamp}","${reading.weight}","${reading.elapsedTime}"`);
  }
}

(async () => {
  const channel = process.argv.includes('--chrome') ? 'chrome' : undefined;
  const browser = await chromium.launch({ channel });
  try {
    await testHistory(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
