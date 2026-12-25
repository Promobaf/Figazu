const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

// A small editor fixture exercises tab routing, page rename and native Figma clipboard data.
const editor = `<aside aria-label="Left sidebar"><div>Pages</div><button aria-label="Add page">+</button>
  <div id="pages"><div>Page 1</div></div><div id="layers"></div></aside><canvas tabindex="0"></canvas>
  <script>
  document.querySelector('button').onclick = () => {
    const row = document.createElement('div'); row.textContent = 'Page 2'; pages.append(row);
    row.ondblclick = () => {
      const input = document.createElement('input'); input.value = row.textContent; row.replaceChildren(input); input.focus();
      input.onkeydown = e => { if (e.key === 'Enter') row.textContent = input.value; };
    };
  };
  document.addEventListener('paste', e => {
    window.pastes = (window.pastes || 0) + 1;
    window.nativePaste = e.isTrusted;
    window.received = e.clipboardData.getData('text/html');
    const row = document.createElement('span'); row.textContent = 'Описание задачи #32512332'; layers.append(row);
  });
  </script>`;

test('Azure → chosen Figma web file, with two tabs and no Figma plugin', { timeout: 45000 }, async t => {
  const context = await chromium.launchPersistentContext('', { channel: 'chrome', headless: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  t.after(() => context.close());
  const browser = await context.browser().newBrowserCDPSession();
  const { id } = await browser.send('Extensions.loadUnpacked', { path: path.resolve(__dirname, '..') });
  await context.route('https://www.figma.com/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>Untitled</title>' + editor }));
  await context.route('https://azure.da.lan/**', route => route.request().url().includes('/_apis/')
    ? route.fulfill({ json: { id: 32512332, fields: { 'System.Title': 'Проверка Figazu', 'System.Description': '<p>Описание для проверки.</p>' } } })
    : route.fulfill({ contentType: 'text/html', body: 'Azure' }));
  const source = context.pages()[0], first = await context.newPage(), second = await context.newPage();
  await first.goto('https://www.figma.com/design/first/Untitled');
  await second.goto('https://www.figma.com/design/second/Untitled');
  await source.goto('https://azure.da.lan/Datagile/_workitems/edit/32512332');
  await source.bringToFront();
  const opening = context.waitForEvent('page');
  await browser.send('Target.createTarget', { url: 'chrome-extension://' + id + '/popup.html', background: true });
  const popup = await opening;
  popup.setDefaultTimeout(6500);
  await popup.getByText('Задача #32512332').waitFor();
  await popup.evaluate(() => { navigator.clipboard.write = async () => {}; });
  await popup.locator('#choose').click();
  const wanted = await popup.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.figma.com/design/second/*' }))[0].id);
  await popup.locator('#target').selectOption(String(wanted));
  await popup.locator('#send-task').click();
  await popup.locator('#send-task:enabled').waitFor();
  assert.match(await popup.locator('#status').innerText(), /Описание добавлено/);
  assert.equal(await popup.locator('#author').isVisible(), false);
  assert.deepEqual(await first.locator('#pages > div').allTextContents(), ['Page 1']);
  assert.deepEqual(await second.locator('#pages > div').allTextContents(), ['Page 1', '32512332 - Проверка Figazu']);
  const html = await second.evaluate(() => window.received);
  assert.equal(await second.evaluate(() => window.pastes), 1);
  const decoded = await popup.evaluate(async html => {
    const { parseClipboardHtml, decodeFigmaData } = await import('./vendor/figma.js');
    return decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges.map(n => n.textData?.characters || n.name);
  }, html);
  assert.ok(decoded.includes('Описание задачи #32512332'));
  assert.ok(decoded.includes('Описание для проверки.'));
  await popup.locator('#send-task').click();
  await popup.locator('#status').filter({ hasText: 'уже есть' }).waitFor();
  assert.equal(await second.locator('#pages > div').count(), 2);
  await second.goto('https://www.figma.com/design/another/Untitled');
  await popup.locator('#send-task').click();
  await popup.locator('#status').filter({ hasText: 'другой файл' }).waitFor();
  assert.equal(await second.locator('#pages > div').count(), 1);
  await first.locator('button').evaluate(el => { el.disabled = true; });
  await popup.locator('#choose').click();
  const readOnly = await popup.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.figma.com/design/first/*' }))[0].id);
  await popup.locator('#target').selectOption(String(readOnly));
  await popup.locator('#send-task').click();
  await popup.locator('#status').filter({ hasText: 'правом редактирования' }).waitFor();
  assert.equal(await first.locator('#pages > div').count(), 1);
});
