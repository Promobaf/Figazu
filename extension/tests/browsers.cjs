// Run after tools/build-browsers.mjs. Use real browser engines and a local stand-in
// for the toolbar, tab messaging and OS clipboard. All page and API data are fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { firefox, webkit } = require('playwright');

const dist = path.resolve('dist');
const azure = 'https://azure.da.lan/Datagile/_workitems/edit/42';
const wiki = 'https://wiki.example.test/display/Team/Guide';
const origin = 'https://figazu.example.test';
const article = '<p><b>5. Раздел</b></p><ol start="2"><li>Проверить <strong>жирный</strong> текст</li>' +
  '<li>Ссылка на <a href="/page">документ</a></li></ol><ul><li>Строка<ul><li>Подпункт</li></ul></li></ul>' +
  '<table><tr><th>Название</th><td>Значение</td></tr></table>';

for (const [name, engine] of [['Firefox', firefox], ['Safari', webkit]]) {
  test(name + ' package produces editable clipboard and file data', { timeout: 45000 }, async t => {
    const dir = path.join(dist, 'Figazu-' + name);
    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.background.scripts, ['figma-tab.js', 'send.js']);
    const browser = await engine.launch({ headless: true });
    t.after(() => browser.close());
    const context = await browser.newContext({ acceptDownloads: true });
    const tab = await context.newPage();
    const popup = await context.newPage();
    popup.setDefaultTimeout(7500);
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.fulfill({ path: path.join(dir, url.pathname.slice(1)) });
      if (url.href === azure) return route.fulfill({ contentType: 'text/html', body: '<title>Azure</title>' });
      if (url.href === wiki) return route.fulfill({ contentType: 'text/html; charset=utf-8', body:
        '<meta charset="utf-8"><meta name="ajs-page-id" content="88"><meta name="ajs-page-title" content="Справка">' +
        '<div class="wiki-content" id="main-content">' + article + '</div>' });
      if (url.pathname === '/Datagile/_apis/wit/workitems/42') return route.fulfill({ json: {
        id: 42, fields: { 'System.Title': 'Задача', 'System.CreatedBy': { displayName: 'Анна' }, 'System.Description': article }
      } });
      return route.abort();
    });
    await tab.addInitScript(() => {
      window.browser = { runtime: { id: 'test', onMessage: { addListener(fn) { window.receive = fn; } } } };
    });
    await popup.exposeFunction('sendToTab', msg => tab.evaluate(message => {
      if (!window.receive) throw new Error('Reader not yet loaded');
      return new Promise(resolve => window.receive(message, { id: 'test' }, resolve));
    }, msg));
    await popup.exposeFunction('injectFiles', async files => {
      for (const file of files) await tab.addScriptTag({ path: path.join(dir, file) });
      return [{ frameId: 0 }];
    });
    await popup.addInitScript(() => {
      window.browser = {
        runtime: { getURL: name => new URL(name, location.href).href },
        tabs: { query: async () => [{ id: 1 }], sendMessage: (id, message) => window.sendToTab(message) },
        scripting: { executeScript: ({ files }) => window.injectFiles(files) }
      };
      Object.defineProperty(navigator.clipboard, 'write', { value: async ([item]) => {
        window.activated = navigator.userActivation.isActive;
        window.payload = await (await item.getType('text/html')).text();
        window.svg = await (await item.getType('text/plain')).text();
      } });
    });
    for (const address of [azure, wiki]) {
      await tab.goto(address);
      await popup.goto(origin + '/popup.html');
      await popup.locator('#copy:enabled').waitFor();
      if (address === azure) await popup.locator('#author').filter({ hasText: /^Автор — Анна$/ }).waitFor();
      else assert.equal(await popup.locator('#author').isVisible(), false);
      await popup.locator('#copy').click();
      await popup.locator('#copy:enabled').waitFor();
      assert.match(await popup.locator('#status').innerText(), /Скопировано/);
      const downloading = popup.waitForEvent('download');
      await popup.locator('#save-fig').click();
      const download = await downloading;
      assert.equal(download.suggestedFilename(), address === azure ? 'Azure-42.fig' : 'Confluence-88.fig');
      const bytes = await readFile(await download.path());
      const result = await popup.evaluate(async data => {
        const { parseClipboardHtml, decodeFigmaData, unzipSync } = await import('./vendor/figma.js');
        const files = unzipSync(Uint8Array.from(atob(data), c => c.charCodeAt(0)));
        const scenes = [parseClipboardHtml(window.payload).fig, files['canvas.fig']].map(bytes => {
          const nodes = decodeFigmaData(bytes).message.nodeChanges;
          return nodes.filter(n => n.type === 'TEXT').map(n => [n.textData.characters, n.fontName.style]);
        });
        const svg = new DOMParser().parseFromString(window.svg, 'image/svg+xml');
        return { scenes, activated: window.activated, svg: svg.documentElement.textContent };
      }, bytes.toString('base64'));
      assert.equal(result.activated, true, 'clipboard write must start during the click');
      assert.match(result.svg, /Значение/);
      assert.deepEqual(result.scenes[0], result.scenes[1]);
      const text = result.scenes[0].map(row => row[0]);
      assert.ok(result.scenes[0].some(([label, font]) => label === '5. Раздел' && font === 'Bold'));
      assert.ok(text.includes(address === azure ? 'Автор — Анна' : 'Справка'));
      assert.deepEqual(text.slice(-6), ['2. Проверить жирный текст', '3. Ссылка на документ', '• Строка', '◦ Подпункт', 'Название', 'Значение']);
    }
  });
}
