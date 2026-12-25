const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

test('copies a Confluence page, its selected passage and a Cloud page with the installed action', async t => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging']
  });
  t.after(() => context.close());
  const browser = await context.browser().newBrowserCDPSession();
  const { id } = await browser.send('Extensions.loadUnpacked', { path: path.resolve(__dirname, '..') });
  const tab = context.pages()[0];
  const wiki = 'https://wiki.example.test';
  const dc = wiki + '/confluence/display/TEAM/Review';
  const sections = wiki + '/confluence/pages/viewpage.action?pageId=124';
  const longItem = 'Проверить ' + 'отображение каждой записи '.repeat(12) + 'после фильтрации.';
  const outline = `<ol start="5">
    <li><p><strong>Просмотр</strong></p><ol>
      <li><p>Открыть список</p></li><li><div>Открыть карточку</div></li>
    </ol></li>
    <li><span style="font-weight: 700">Доступ</span><ol><li>Права доступа</li></ol></li>
    <li><p><b>Форма списка</b></p>
      <ul><li>Фильтр</li><li><p>Колонки</p>
        <ul><li>Флажок<ul><li>Условие</li></ul></li><li>Название</li></ul>
      </li><li>Всего записей</li></ul>
    </li>
    <li><strong>Действия</strong><ul><li>${longItem}</li></ul></li>
  </ol>`;
  const cloud = 'https://example.atlassian.net/wiki/spaces/ENG/pages/456/Rules';
  const body = '<p>Порядок <a href="/guide">проверки</a> заявки.</p>' +
    '<table><tbody><tr><th colspan="2">Срок</th></tr><tr><td>Этап</td><td><p>Два дня</p><p>После согласования</p></td></tr></tbody></table>';
  await context.route('https://**/*', route => {
    const url = route.request().url();
    if (url === sections) return route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<meta name="ajs-page-id" content="124"><meta name="ajs-page-title" content="Разделы">' +
      '<div id="main-content" class="wiki-content">' + outline + '</div>' });
    if (url === dc) return route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<meta name="ajs-page-id" content="123"><meta name="ajs-page-title" content="Проверка"><meta name="ajs-space-name" content="Команда">' +
      '<nav>Меню сайта</nav><div id="main-content" class="wiki-content">' + body + '<button>Редактировать</button></div><aside>Комментарии</aside>' });
    if (url === cloud) return route.fulfill({ contentType: 'text/html', body: '<title>Rules - Confluence</title>' });
    if (url === 'https://example.atlassian.net/wiki/api/v2/pages/456?body-format=view') return route.fulfill({
      json: { id: '456', title: 'Правила', body: { view: { value: body } } }
    });
    return route.abort();
  });

  async function openPopup() {
    await tab.bringToFront();
    // Invoke the real action to grant activeTab on this otherwise unlisted host.
    const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const target = targetInfos.find(info => info.url === tab.url()) || targetInfos[0];
    await browser.send('Extensions.triggerAction', { id, targetId: target.targetId });
    const opening = context.waitForEvent('page');
    await browser.send('Target.createTarget', { url: 'chrome-extension://' + id + '/popup.html', background: true });
    const popup = await opening;
    popup.setDefaultTimeout(7000);
    await popup.waitForLoadState();
    return popup;
  }
  async function copy(popup) {
    await popup.evaluate(() => { navigator.clipboard.write = async ([item]) => {
      const { parseClipboardHtml, decodeFigmaData } = await import('./vendor/figma.js');
      const html = await (await item.getType('text/html')).text();
      const svg = new DOMParser().parseFromString(await (await item.getType('text/plain')).text(), 'image/svg+xml');
      const nodes = decodeFigmaData(parseClipboardHtml(html).fig).message.nodeChanges;
      window.result = {
        text: nodes.filter(n => n.type === 'TEXT').map(n => n.textData.characters),
        paragraphs: nodes.filter(n => n.type === 'TEXT').map(n => ({
          text: n.textData.characters, font: n.fontName.style, x: n.transform.m02, y: n.transform.m12,
          width: n.size.x, height: n.size.y, lines: n.derivedTextData.baselines
        })),
        svgBold: [...svg.querySelectorAll('text[font-weight="700"]')].map(el => el.textContent),
        widths: nodes.filter(n => n.type === 'FRAME').map(n => n.size.x),
        links: [...svg.querySelectorAll('a')].map(a => a.getAttribute('href')),
        cells: [...svg.querySelectorAll('rect[stroke]')].map(r => ['x','y','width','height'].map(k => Number(r.getAttribute(k)))),
        frames: nodes.filter(n => n.type === 'FRAME').map(n => ({
          name: n.name, x: n.transform.m02, width: n.size.x, hasBorder: Boolean(n.strokePaints?.length)
        }))
      };
    }; });
    await popup.locator('#copy').click();
    await popup.locator('#copy:enabled').waitFor();
    assert.match(await popup.locator('#status').innerText(), /Скопировано/);
    return popup.evaluate(() => window.result);
  }

  await tab.goto(dc);
  const whole = await openPopup();
  await whole.getByText('Страница Confluence · Проверка').waitFor();
  const page = await copy(whole);
  assert.deepEqual(page.text, ['Confluence / Команда', 'Проверка', dc, 'Порядок проверки заявки.', 'Срок', 'Этап', 'Два дня', 'После согласования']);
  assert.ok(page.links.includes(wiki + '/guide'));
  assert.ok(page.widths.includes(1024));
  assert.ok(page.frames.every(frame => frame.x >= 0), 'all content lies inside the pasted frame');
  const nativeCells = page.frames.filter(frame => frame.name === 'Table Cell' || frame.name === 'Table Head');
  assert.equal(nativeCells.length, 3);
  assert.ok(nativeCells.every(cell => cell.hasBorder));
  assert.equal(nativeCells[0].width, nativeCells[1].width + nativeCells[2].width);
  assert.equal(nativeCells[2].x, nativeCells[1].width);
  assert.equal(page.cells.length, 3);
  const [header, left, right] = page.cells;
  assert.equal(left[1], right[1]);
  assert.ok(right[0] > left[0] && header[2] > left[2] && left[1] > header[1]);
  await whole.close();

  await tab.locator('#main-content a').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const part = await openPopup();
  await part.getByText('Фрагмент Confluence · Проверка').waitFor();
  const fragment = await copy(part);
  assert.deepEqual(fragment.text, ['Confluence / Команда', 'Проверка', dc, 'проверки']);
  assert.ok(fragment.links.includes(wiki + '/guide'));
  await part.close();

  await tab.goto(sections);
  const listPopup = await openPopup();
  await listPopup.getByText('Страница Confluence · Разделы').waitFor();
  const list = await copy(listPopup);
  const headings = ['5. Просмотр', '6. Доступ', '7. Форма списка', '8. Действия'];
  assert.deepEqual(list.text.slice(3), [
    headings[0], '1. Открыть список', '2. Открыть карточку', headings[1], '1. Права доступа',
    headings[2], '• Фильтр', '• Колонки', '◦ Флажок', '▪ Условие', '◦ Название', '• Всего записей',
    headings[3], '• ' + longItem
  ]);
  assert.ok(list.widths.includes(1200));
  assert.deepEqual(list.svgBold, headings);
  const rows = list.paragraphs.slice(3);
  assert.deepEqual(rows.filter(row => row.font === 'Bold').map(row => row.text), headings);
  assert.equal(rows[1].y - rows[0].y, 38);
  assert.equal(rows[2].y - rows[1].y, 22);
  assert.equal(rows[3].y - rows[2].y, 38);
  assert.equal(rows[8].x - rows[7].x, 47);
  assert.equal(rows[9].x - rows[8].x, 47);
  assert.equal(rows[11].x, rows[7].x);
  const last = rows.at(-1);
  assert.ok(last.lines.length > 1 && last.lines.slice(1).every(line => line.position.x > 0));
  assert.ok(last.lines.every(line => line.width + line.position.x <= last.width + 1));
  assert.equal(last.height, last.lines.length * 22);
  await listPopup.close();

  await tab.locator('#main-content > ol > li').nth(2).locator('strong, b').evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const oneSection = await openPopup();
  await oneSection.getByText('Фрагмент Confluence · Разделы').waitFor();
  assert.deepEqual((await copy(oneSection)).text.slice(3), ['7. Форма списка']);
  await oneSection.close();

  await tab.goto(cloud);
  const cloudPage = await openPopup();
  await cloudPage.getByText('Страница Confluence · Rules').waitFor();
  const result = await copy(cloudPage);
  assert.ok(result.text.includes('Правила') && result.text.includes('После согласования'));
  const downloading = cloudPage.waitForEvent('download');
  await cloudPage.locator('#save-fig').click();
  assert.equal((await downloading).suggestedFilename(), 'Confluence-456.fig');
});
