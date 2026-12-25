const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const read = name => fs.readFile(path.resolve(__dirname, '..', name), 'utf8');

test('Azure login retries the scan and import, stays in the iframe and can be cleared', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  const username = 'TEST\\дизайнер', password = 'sample-only:пример';
  const expected = 'Basic ' + Buffer.from(username + ':' + password).toString('base64');
  const calls = [], errors = [];
  let deny = false, forbidden = false;
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://figma.test/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.route('https://azure.da.lan/**', async route => {
    const req = route.request(), headers = await req.allHeaders();
    const url = new URL(req.url());
    const cors = { 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Credentials': 'true' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors,
      'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST' } });
    assert.ok(url.pathname.startsWith('/Datagile/'));
    calls.push({ path: url.pathname, authenticated: headers.authorization === expected, hasAuth: !!headers.authorization });
    if (forbidden) return route.fulfill({ status: 403, headers: cors, body: '' });
    if (headers.authorization !== expected || deny) return route.fulfill({ status: 401, headers: cors, body: '' });
    if (url.pathname.endsWith('/wiql')) {
      assert.match(headers['content-type'], /application\/json/);
      return route.fulfill({ headers: cors, json: { workItems: [] } });
    }
    if (url.pathname.endsWith('/attachments/1')) return route.fulfill({ status: 404, headers: cors, body: '' });
    return route.fulfill({ headers: cors, json: { id: 42, fields: { 'System.Title': 'Тест входа',
      'System.Description': '<img src="/Datagile/_apis/wit/attachments/1">' } } });
  });
  await page.goto('https://figma.test/');
  await page.evaluate(html => {
    window.__html__ = html;
    window.hostMessages = [];
    window.addEventListener('message', e => { if (e.data?.pluginMessage) window.hostMessages.push(e.data.pluginMessage); });
  }, await read('ui.html'));
  await page.addScriptTag({ content: await read('tests/figma-host.js') });
  await page.addScriptTag({ content: await read('code.js') });
  const ui = page.frameLocator('iframe');
  async function apply() {
    await ui.getByLabel('Логин', { exact: true }).fill(username);
    await ui.getByLabel('Пароль', { exact: true }).fill(password);
    await ui.locator('#apply-auth').click();
  }
  await ui.locator('#auto-mode').click();
  await ui.locator('#rule-project').fill('GIS BIOM');
  await ui.locator('#preview-rule').click();
  await ui.locator('#azure-auth').waitFor();
  if (process.env.PLUGIN_SCREENSHOT_DIR) {
    await fs.mkdir(process.env.PLUGIN_SCREENSHOT_DIR, { recursive: true });
    await page.locator('iframe').screenshot({ path: path.join(process.env.PLUGIN_SCREENSHOT_DIR, 'azure-sign-in.png') });
  }
  assert.equal(await ui.locator('#azure-password').getAttribute('type'), 'password');
  assert.equal(calls[0].hasAuth, false);
  await apply();
  await ui.locator('#rule-preview').waitFor();
  assert.equal(await ui.locator('#azure-password').inputValue(), '');
  await ui.locator('#save-rule').click();
  await ui.locator('#rule-status').filter({ hasText: 'Проверено' }).waitFor();

  deny = true;
  await ui.locator('#check-now').click();
  await ui.locator('#rule-heading').filter({ hasText: 'Требуется вход' }).waitFor();
  const count = calls.length;
  await ui.locator('#check-now').press('Enter');
  await ui.locator('#rule-status').filter({ hasText: 'Введите логин и пароль заново' }).waitFor();
  assert.equal(calls.length, count);
  deny = false;
  await apply();
  await ui.locator('#rule-status').filter({ hasText: 'Проверено' }).waitFor();
  await ui.locator('#stop-rule').click();
  await ui.locator('#rule-heading').filter({ hasText: 'остановлено' }).waitFor();
  await ui.locator('#manual-mode').click();
  await ui.locator('#auth-toggle').click();
  await ui.locator('#reset-auth').click();
  await ui.locator('#url').fill('42');
  await ui.locator('#import').click();
  await ui.locator('#azure-auth').waitFor();
  assert.equal(calls.at(-1).hasAuth, false);
  await apply();
  await ui.locator('#status').filter({ hasText: 'Создана страница #42' }).waitFor();
  assert.ok(calls.some(r => r.authenticated && r.path.endsWith('/attachments/1')));

  forbidden = true;
  await ui.locator('#import').click();
  await ui.locator('#status').filter({ hasText: 'Недостаточно прав' }).waitFor();
  assert.equal(await ui.locator('#azure-auth').isVisible(), false);
  const persisted = await page.evaluate(() => JSON.stringify([window.hostMessages, [...figma.clientStorage.values],
    [...figma.root.data], inspectDocument()]));
  for (const value of [password, expected, username]) assert.ok(!persisted.includes(value));
  assert.deepEqual(errors, []);
});
