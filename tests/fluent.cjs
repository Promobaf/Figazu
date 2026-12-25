const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { webLightTheme, webDarkTheme } = require('@fluentui/tokens');

const read = name => fs.readFile(path.resolve(__dirname, '..', name), 'utf8');
test('Fluent follows the editor theme and keeps the task sheet readable without Segoe UI', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'dark', viewport: { width: 900, height: 800 } });
  await page.route('https://figma.test/', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
  await page.goto('https://figma.test/');
  await page.evaluate(html => { window.__html__ = html; }, await read('ui.html'));
  await page.addScriptTag({ content: await read('tests/figma-host.js') });
  await page.evaluate(() => { figma.loadFontAsync = async f => { if (f.family === 'Segoe UI') throw Error('Unavailable'); }; });
  await page.addScriptTag({ content: await read('code.js') });
  const ui = page.frameLocator('iframe');
  await ui.locator('#url').fill('1012259');
  const shots = process.env.PLUGIN_SCREENSHOT_DIR;
  if (shots) await fs.mkdir(shots, { recursive: true });
  const body = ui.locator('body');
  for (const [themeClass, palette] of [['figma-light', webLightTheme], ['figma-dark', webDarkTheme]]) {
    const result = await body.evaluate((b, themeClass) => {
      document.documentElement.className = themeClass;
      document.activeElement.blur();
      const css = getComputedStyle(b);
      return { paper: css.getPropertyValue('--colorNeutralBackground1').trim(), overflow: document.documentElement.scrollWidth > innerWidth };
    }, themeClass);
    assert.deepEqual(result, { paper: palette.colorNeutralBackground1, overflow: false });
    if (shots) await page.locator('iframe').screenshot({ path: path.join(shots, themeClass + '.png') });
  }
  await ui.getByRole('button', { name: 'Автосоздание' }).click();
  if (shots) await page.locator('iframe').screenshot({ path: path.join(shots, 'rule-dark.png') });
  const doc = await page.evaluate(async () => {
    await figma.ui.onmessage({ type: 'import', item: { id: 1012259, title: 'Доступ к отчётам',
      key: 'task-1012259', url: 'https://azure.da.lan/Datagile/_workitems/edit/1012259' },
      blocks: [{ kind: 'text', runs: [{ text: 'Подробное описание. '.repeat(200) }] }] });
    const sheet = figma.currentPage.children[0].children[0];
    const [header, contents] = sheet.children;
    const title = header.children.find(n => n.name === 'Название задачи');
    const text = contents.children[0];
    return { title: title.characters, font: title.fontName, size: title.fontSize, line: title.lineHeight,
      body: text.fontName, wrap: text.textAutoResize, width: text.layoutSizingHorizontal, fill: sheet.fills[0].color };
  });
  assert.equal(doc.title, 'Доступ к отчётам');
  assert.deepEqual(doc.font, { family: 'Inter', style: 'Semi Bold' });
  assert.equal(doc.size, parseFloat(webLightTheme.fontSizeHero700));
  assert.equal(doc.line.value, parseFloat(webLightTheme.lineHeightHero700));
  assert.deepEqual(doc.body, { family: 'Inter', style: 'Regular' });
  assert.deepEqual([doc.wrap, doc.width], ['HEIGHT', 'FILL']);
  assert.deepEqual(doc.fill, { r: 1, g: 1, b: 1 });
});
