// Run with Node, Playwright and an installed Chrome. All Azure responses are fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

test('installed extension exports the open Azure task for direct SVG paste or file import', async t => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome', headless: true, acceptDownloads: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging']
  });
  t.after(() => context.close());
  const browser = await context.browser().newBrowserCDPSession();
  const { id } = await browser.send('Extensions.loadUnpacked', { path: path.resolve(__dirname, '..') });
  const tab = context.pages()[0];
  const origin = 'https://azure.da.lan';
  const url = origin + '/Datagile/GIS%20BIOM/_workitems/edit/1012259?view=details&x=1#discussion';
  const requests = [];
  let denied = false;
  let revisedTask = false;
  const opening = '🗂 Описание задачи. '.repeat(12);
  const linkLabel = 'правила обработки задачи '.repeat(7).trimEnd();
  const ending = ' После ссылки абзац продолжается.';
  const prose = opening + linkLabel + ending;
  const png = await tab.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 16;
    canvas.getContext('2d').fillRect(0, 0, 32, 16);
    return canvas.toDataURL().split(',')[1];
  });
  await context.addCookies([{ name: 'test-session', value: 'signed-in', url: origin, httpOnly: true }]);
  await context.route('https://**/*', async route => {
    const req = route.request(), address = new URL(req.url());
    requests.push(address.href);
    if (address.origin !== origin) return route.abort();
    if (address.pathname.includes('/_workitems/edit/')) return route.fulfill({ contentType: 'text/html', body: '<title>Azure</title>' });
    if (!(await req.allHeaders()).cookie?.includes('test-session=signed-in') || denied) return route.fulfill({ status: 403, body: '' });
    if (address.pathname.endsWith('/attachments/1')) return route.fulfill({ contentType: 'application/octet-stream', body: Buffer.from(png, 'base64') });
    assert.equal(address.pathname, '/Datagile/_apis/wit/workitems/1012259');
    const requested = address.searchParams.get('fields').split(',');
    assert.ok(requested.includes('System.CreatedBy'));
    if (requested.length === 1) return route.fulfill({ json: { id: 1012259, fields: {
      'System.CreatedBy': { displayName: 'Анна Иванова', uniqueName: 'author@example.org' }
    } } });
    await route.fulfill({ json: { id: 1012259, fields: {
      'System.Title': 'Отчёт <A&B>', 'System.TeamProject': 'GIS BIOM',
      'System.CreatedBy': revisedTask ? 'Анна Иванова <author@example.org>' : { displayName: 'Анна Иванова', uniqueName: 'author@example.org' },
      'System.AssignedTo': 'Иван Петров <assignee@example.org>',
      'System.Description': '<h2>Условия</h2><ol><li><p>Первая строка</p></li></ol>' +
        '<p>5. <b>Требования к заявке</b></p>' +
        '<p>Отправить <strong>только после проверки</strong> заявки.</p>' +
        '<img src="_apis/wit/attachments/1"><img alt="Внешнее фото" src="https://example.org/photo.png">' +
        '<p>См. <a href="https://example.org/spec?q=a&amp;b=2"><b>Требования</b></a> и <a href="/Datagile/wiki">Требования</a>.</p>' +
        '<p>Подробнее: https://example.org/info. <a href="mailto:team@example.org">Написать</a> <a href="javascript:void(0)">Текст</a></p>' +
        '<p>' + opening + '<a href="/Datagile/guide">' + linkLabel + '</a>' + ending + '</p>' +
        '<p>Первая строка адреса<br>Вторая строка адреса</p>' +
        '<script>alert(1)</script>' + (revisedTask ? '<table><tr><th>Этап</th><td>Готово</td></tr></table>' : '')
    } } });
  });

  // A background extension page exercises the popup with the Azure tab selected.
  async function openPopup() {
    await tab.bringToFront();
    const opening = context.waitForEvent('page');
    await browser.send('Target.createTarget', { url: 'chrome-extension://' + id + '/popup.html', background: true });
    const popup = await opening;
    popup.setDefaultTimeout(7000);
    await popup.waitForLoadState();
    return popup;
  }
  const wrongTab = await openPopup();
  await wrongTab.getByText('Откройте задачу Azure Boards').waitFor();
  assert.equal(await wrongTab.locator('#copy').isDisabled(), true);
  await wrongTab.close();

  await tab.goto(url);
  const popup = await openPopup();
  await popup.getByText('Задача #1012259').waitFor();
  await popup.locator('#author').filter({ hasText: /^Автор — Анна Иванова$/ }).waitFor();
  assert.deepEqual(requests.map(url => new URL(url).searchParams.get('fields')).filter(Boolean), ['System.CreatedBy']);
  if (process.env.PLUGIN_SCREENSHOT_DIR) {
    await popup.locator('body').screenshot({ path: path.join(process.env.PLUGIN_SCREENSHOT_DIR, 'popup.png') });
  }
  // Capture the clipboard payload without modifying the user's Windows clipboard.
  const problems = [];
  popup.on('console', msg => { if (['error','warning'].includes(msg.type())) problems.push(msg.text()); });
  await popup.evaluate(() => { navigator.clipboard.write = async ([item]) => {
    window.copied = await (await item.getType('text/plain')).text();
    window.nativeHtml = await (await item.getType('text/html')).text();
  }; });
  await popup.locator('#copy').click();
  await popup.waitForFunction(() => !document.querySelector('#copy').disabled);
  assert.match(await popup.locator('#status').innerText(), /Скопировано.*Недоступных изображений: 1/, problems.join('\n'));
  const svg = await popup.evaluate(() => window.copied);
  const parsed = await popup.evaluate(text => {
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    return { root: xml.documentElement.localName, lines: [...xml.querySelectorAll('text')].map(el => el.textContent),
      links: [...xml.querySelectorAll('a')].map(el => [el.textContent, el.getAttribute('href')]),
      image: xml.querySelector('image')?.getAttributeNS('http://www.w3.org/1999/xlink', 'href'), scripts: xml.querySelectorAll('script').length };
  }, svg);
  assert.equal(parsed.root, 'svg');
  assert.ok(parsed.lines.includes('Отчёт <A&B>'));
  assert.ok(parsed.lines.includes('Автор — Анна Иванова'));
  assert.ok(!svg.includes('Иван Петров'));
  assert.ok(parsed.lines.includes('1. Первая строка'));
  assert.ok(parsed.lines.includes('5. Требования к заявке'));
  const expected = [[url, url], ['Требования', 'https://example.org/spec?q=a&b=2'], ['Требования', origin + '/Datagile/wiki'],
    ['https://example.org/info', 'https://example.org/info'], ['Написать', 'mailto:team@example.org'], [linkLabel, origin + '/Datagile/guide']];
  for (const [label, href] of expected) assert.ok(parsed.links.some(([text, target]) => text === label && target === href), label);
  assert.ok(parsed.lines.some(text => text.includes('https://example.org/photo.png')));
  assert.ok(parsed.lines.includes(prose));
  assert.match(parsed.image, /^data:image\/png;base64,/);
  assert.equal(parsed.scripts, 0);
  assert.ok(requests.every(address => new URL(address).origin === origin));
  const downloading = popup.waitForEvent('download');
  await popup.locator('#save').click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'Azure-1012259.svg');
  assert.equal(await readFile(await download.path(), 'utf8'), svg);
  const savingFig = popup.waitForEvent('download');
  await popup.locator('#save-fig').click();
  const figDownload = await savingFig;
  assert.equal(figDownload.suggestedFilename(), 'Azure-1012259.fig');
  if (process.env.FIGAZU_TEST_FIG) await figDownload.saveAs(process.env.FIGAZU_TEST_FIG);
  const fig = await readFile(await figDownload.path());
  const native = await popup.evaluate(async base64 => {
    const { unzipSync, parseClipboardHtml, decodeFigmaData } = await import('./vendor/figma.js');
    const files = unzipSync(Uint8Array.from(atob(base64), c => c.charCodeAt(0)));
    const scenes = [parseClipboardHtml(window.nativeHtml).fig, files['canvas.fig']].map(bytes => decodeFigmaData(bytes).message.nodeChanges);
    return { images: Object.keys(files).filter(k => /^images\/[a-f0-9]{40}$/.test(k)).length,
      meta: JSON.parse(new TextDecoder().decode(files['meta.json'])), thumbnail: [...files['thumbnail.png'].slice(0, 4)],
      paragraphs: scenes.map(nodes => nodes.filter(n => n.type === 'TEXT').map(n => {
        const { characters, styleOverrideTable = [], characterStyleIDs = [] } = n.textData;
        const links = [];
        if (n.hyperlink) links.push([characters, n.hyperlink.url]);
        for (const style of styleOverrideTable) {
          if (!style.hyperlink) continue;
          const start = characterStyleIDs.indexOf(style.styleID);
          const end = characterStyleIDs.lastIndexOf(style.styleID) + 1;
          links.push([characters.slice(start, end), style.hyperlink.url]);
        }
        const boxes = n.derivedTextData.hyperlinkBoxes || [];
        const bold = styleOverrideTable.filter(style => style.fontName?.style === 'Bold').map(style =>
          characters.slice(characterStyleIDs.indexOf(style.styleID), characterStyleIDs.lastIndexOf(style.styleID) + 1));
        return { characters, links, bold, font: n.fontName.style, resize: n.textAutoResize, width: n.size.x, lines: n.derivedTextData.baselines.length,
          boxes: boxes.map(b => [b.url, b.bounds.w, b.bounds.h]) };
      })) };
  }, fig.toString('base64'));
  assert.equal(native.images, 1);
  assert.deepEqual(native.thumbnail, [137,80,78,71]);
  assert.match(native.meta.file_name, /1012259/);
  for (const paragraphs of native.paragraphs) {
    const links = paragraphs.flatMap(p => p.links);
    assert.ok(paragraphs.some(p => p.characters === 'Автор — Анна Иванова'));
    assert.equal(paragraphs.find(p => p.characters === '5. Требования к заявке').font, 'Bold');
    assert.deepEqual(paragraphs.find(p => p.characters === 'Отправить только после проверки заявки.').bold, ['только после проверки']);
    assert.deepEqual(paragraphs.find(p => p.characters.startsWith('См. ')).bold, ['Требования']);
    for (const [label, href] of expected) assert.ok(links.some(([text, target]) => target === href && text === label), label);
    assert.ok(links.every(([, href]) => !href.startsWith('javascript:')));
    const paragraph = paragraphs.find(p => p.characters === prose);
    assert.ok(paragraph, 'one editable layer for the entire wrapped paragraph');
    assert.equal(paragraph.resize, 'HEIGHT');
    assert.equal(paragraph.width, 688);
    assert.ok(paragraph.lines > 2);
    assert.ok(paragraph.boxes.length >= 2 && paragraph.boxes.every(([url, w, h]) => url === origin + '/Datagile/guide' && w > 0 && h > 0));
    for (const text of ['Условия', '1. Первая строка', 'Первая строка адреса', 'Вторая строка адреса'])
      assert.ok(paragraphs.some(p => p.characters === text));
  }
  // Same task, different page address. An open popup must refresh the source link.
  revisedTask = true;
  await tab.evaluate(() => history.replaceState(null, '', '?view=updated#second'));
  const resaving = popup.waitForEvent('download');
  await popup.locator('#save').click();
  const revised = await readFile(await (await resaving).path(), 'utf8');
  assert.ok(revised.includes('?view=updated#second'));
  assert.match(revised, /<svg[^>]+width="1024"/);
  assert.ok(revised.includes('Этап') && revised.includes('Готово') && revised.includes('Автор — Анна Иванова'));
  assert.ok(!revised.includes('author@example.org'));
  assert.ok(!revised.includes('#discussion'));
  await popup.close();

  denied = true;
  await tab.evaluate(() => history.replaceState(null, '', '../..' + '/_boards/board?workitem=1012259'));
  const locked = await openPopup();
  await locked.getByText('Задача #1012259').waitFor();
  await locked.locator('#copy').click();
  await locked.getByText('Azure отказал в доступе к задаче.').waitFor();
  assert.equal(await locked.locator('#author').isVisible(), false);
  assert.equal(await locked.locator('#copy').isEnabled(), true);
});
