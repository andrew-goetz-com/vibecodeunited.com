// Optional local browser check. Requires Playwright and Chromium.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {once} = require('node:events');

async function check() {
  const {makeServer} = await import('../../server.mjs');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: ['--enable-features=Vulkan', '--use-vulkan=swiftshader', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  });
  const server = makeServer().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    console.log(browser.version());
    const page = await browser.newPage({reducedMotion: 'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      if (!window.GPUAdapter) return;
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await request.apply(this, args);
        window.loseDevice = () => device.destroy();
        return device;
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/apps/blood-prototype/');
    await page.getByRole('link', {name: /Compare Reef/}).click();
    await page.waitForURL('**/apps/reef-gpu/');
    const status = page.locator('#status');
    await page.waitForFunction(() => !document.querySelector('#run').disabled || /only|unavailable/.test(document.querySelector('#status').textContent));
    console.log(await status.textContent());
    assert.equal(await page.locator('#run').isEnabled(), true);
    await page.click('#solo');
    assert(await page.locator('#reference').isHidden());
    await page.click('#run');
    await page.waitForFunction(() => !document.querySelector('#play').disabled);
    console.log(await page.locator('section').innerText(), await page.locator('#result').innerText());
    assert.match(await page.locator('#result').innerText(), /Exact match · 248832 pixels/);
    await page.click('#solo');
    await page.evaluate(() => window.loseDevice());
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Device lost'));
    assert(await page.locator('#reference').isVisible());
    assert(await page.locator('#run').isDisabled());
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', {value: undefined}));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Blood Wasm only'));
    assert(await page.locator('#run').isDisabled());
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('#frame').textContent !== 't = 0');
    await page.route('**/reef.wasm', route => route.fulfill({status: 503}));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Blood Wasm unavailable'));
    assert(await page.locator('#play').isDisabled());
    assert.deepEqual(errors, []);
  } finally {
    server.close();
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
