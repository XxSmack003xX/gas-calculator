// Opens the page in Chrome with the real Leaflet and plans a trip. Run by GitHub Actions.
// The outside services are stand-ins and no map pictures are downloaded.
//   npm install --no-save playwright-core && node test/browser-check.js
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { startMocks } from './mock-services.js';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const mocks = await startMocks();
const config = loadConfig({ ...mocks.env, PHOTON_INTERVAL_MS: '0', OSRM_INTERVAL_MS: '0' });
const server = createApp(config).listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  page.setDefaultTimeout(10_000);
  const problems = [];
  let tiles = 0;
  page.on('pageerror', (err) => problems.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(msg.text()); });
  await page.route('https://tile.openstreetmap.org/**', (route) => {
    tiles += 1;
    return route.fulfill({ contentType: 'image/png', body: PIXEL });
  });

  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (const [box, text] of [['#from', 'boston'], ['#to', 'new york']]) {
    await page.click(box);
    await page.keyboard.type(text);
    await page.click(`${box}-list li`);
  }
  await page.selectOption('#year', '2020');
  await page.selectOption('#make', 'BMW');
  await page.waitForFunction(() => document.getElementById('out-total').textContent !== '$–');

  // Premium: the median of MA $3.90, NY $4.00 and CT $4.10. 215.0 miles / 30 mpg * $4.00
  await page.waitForFunction(() => document.getElementById('price').value === '4.00');
  assert.equal(await page.textContent('#out-total'), '$28.67');
  assert.deepEqual(await page.locator('#state-prices li').allTextContents(), ['Massachusetts$3.90', 'Connecticut$4.10', 'New York$4.00']);
  assert.match(await page.textContent('#state-prices .note'), /AAA, 12\/31\/26/);

  // A typed price wins until the box is cleared.
  await page.fill('#price', '5');
  assert.equal(await page.textContent('#out-total'), '$35.83');
  await page.fill('#price', '');
  await page.press('#price', 'Tab');
  assert.equal(await page.inputValue('#price'), '4.00');
  await page.waitForSelector('#map path.leaflet-interactive, #map .leaflet-overlay-pane path', { state: 'attached' });
  assert.equal(await page.locator('#map .leaflet-overlay-pane path').count(), 2, 'route line and its outline');
  assert.equal(await page.locator('#map .pin').count(), 2, 'start and end pins');
  assert.ok(await page.locator('#map .leaflet-control-attribution').isVisible(), 'map credit');
  assert.ok(tiles > 0, 'map asked for pictures');
  assert.deepEqual(problems, []);
  console.log(`Browser check passed, ${tiles} map tiles requested.`);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
  await mocks.close();
}
