// Run with Node, Playwright and Chrome installed. All Azure traffic is fulfilled locally.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFile(path.join(root, name), 'utf8');
const task = 'https://azure.da.lan/Datagile/GIS%20BIOM/_workitems/edit/1012259';
const source = 'https://azure.da.lan/Datagile/_apis/wit/attachments/123';
const fixture = '<h2>Условия</h2><p>См. <a href="https://example.org/req"><strong>требования</strong></a> и https://example.org/spec.</p>' +
  '<ol><li><p>Открыть отчёт</p><ul><li>Детали</li></ul></li><li>Выбрать период</li></ol>' +
  '<table><caption>Параметры отчёта</caption><thead><tr><th>Поле</th><th colspan="2">Значения</th></tr></thead>' +
  '<tbody><tr><td rowspan="0">Дата</td><td></td><td><p>До скриншота</p><img alt="Отчёт" src="/Datagile/_apis/wit/attachments/123">' +
  '<p>После скриншота</p></td></tr><tr><td colspan="2"><a href="https://example.org/date">Формат даты</a><br>' +
  'Длинное значение для проверки переноса. '.repeat(18) + '</td></tr></tbody>' +
  '<tfoot><tr><td colspan="3">Итого</td></tr></tfoot></table><img src="https://outside.invalid/private.png">' +
  '<p>Длинный текст для проверки переноса строк. </p>'.repeat(60);

test('Task number, full URL and browser export update the same editable document', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ acceptDownloads: true });
  await context.addCookies([{ name: 'test-session', value: 'signed-in', url: 'https://azure.da.lan',
    secure: true, httpOnly: true, sameSite: 'Lax' }]);
  let title = 'Проверка отчёта', failDirect = false, empty = false;
  let creator = { displayName: 'Анна Иванова', uniqueName: 'author@example.org' };
  let packet, png, privateReads = 0;
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const unexpected = [];
  page.on('pageerror', error => unexpected.push(error.message));
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'figma.test') return route.fulfill({ contentType: 'text/html', body: '<meta charset="utf-8"><body></body>' });
    if (url.hostname !== 'azure.da.lan') { unexpected.push(req.url()); return route.abort(); }
    if (url.pathname.includes('_workitems/edit/')) return route.fulfill({ contentType: 'text/html', body: '<title>Корпоративная задача</title>' });
    const caller = req.frame().page();
    if (failDirect && caller === page) return route.abort();
    if (caller !== page && !(await req.allHeaders()).cookie?.includes('test-session=signed-in'))
      return route.fulfill({ status: 401, body: '' });
    const headers = { 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Credentials': 'true' };
    if (url.pathname.endsWith('/attachments/123')) {
      privateReads++;
      return route.fulfill({ headers, contentType: 'application/octet-stream', body: png });
    }
    assert.match(url.pathname, /\/_apis\/wit\/workitems\/\d+$/);
    assert.ok(url.searchParams.get('fields').split(',').includes('System.CreatedBy'));
    const id = Number(url.pathname.split('/').pop());
    return route.fulfill({ headers, json: { id, url: url.origin + url.pathname, fields: {
      'System.TeamProject': 'GIS BIOM', 'System.Title': title, 'System.Description': empty ? '' : fixture,
      'System.CreatedBy': creator, 'System.AssignedTo': 'Иван Петров <assignee@example.org>'
    } } });
  });
  await page.goto('https://figma.test/');
  png = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 160;
    c.getContext('2d').fillRect(0, 0, 80, 80);
    return c.toDataURL().split(',')[1];
  }), 'base64');
  await page.evaluate(html => { window.__html__ = html; }, await read('ui.html'));
  await page.addScriptTag({ content: await read('tests/figma-host.js') });
  await page.addScriptTag({ content: await read('code.js') });
  const ui = page.frameLocator('iframe');
  const taskInput = ui.getByLabel('Номер или ссылка на задачу Azure Boards');
  await taskInput.fill('1012259');
  const shotDir = process.env.PLUGIN_SCREENSHOT_DIR;
  if (shotDir) {
    await fs.mkdir(shotDir, { recursive: true });
    await page.locator('iframe').screenshot({ path: path.join(shotDir, 'import.png') });
  }
  const textOnly = ui.getByLabel('Только показать текст');
  const pageName = ui.getByLabel('Название страницы', { exact: true });
  const author = ui.locator('#task-author');
  const description = ui.getByLabel('Описание задачи', { exact: true });
  await textOnly.check();
  await ui.getByRole('button', { name: 'Показать текст задачи' }).click();
  await pageName.waitFor();
  assert.equal(await pageName.inputValue(), '1012259 - Проверка отчёта');
  assert.equal(await author.innerText(), 'Автор — Анна Иванова');
  const copiedDescription = await description.inputValue();
  assert.ok(copiedDescription.startsWith('Условия\nСм. требования (https://example.org/req) и https://example.org/spec.\n1. Открыть отчёт\n    • Детали\n2. Выбрать период'));
  assert.ok(copiedDescription.includes('Отчёт — ' + source));
  assert.ok(copiedDescription.includes('Параметры отчёта\nПоле\tЗначения\t\nДата\t\tДо скриншота Отчёт — ' +
    source + ' После скриншота\n\tФормат даты (https://example.org/date)'));
  assert.equal(privateReads, 0);
  assert.deepEqual(await page.evaluate(() => [figma.root.children.length, figma.currentPage.children.length]), [1, 0]);
  if (shotDir) await page.locator('iframe').screenshot({ path: path.join(shotDir, 'task-text.png') });
  await context.grantPermissions(['clipboard-read'], { origin: 'https://figma.test' });
  for (const [button, confirmation, expected] of [
    ['Копировать название', 'Название скопировано.', '1012259 - Проверка отчёта'],
    ['Копировать описание', 'Описание скопировано.', copiedDescription]
  ]) {
    await ui.getByRole('button', { name: button }).click();
    await ui.getByText(confirmation, { exact: true }).waitFor();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), expected);
  }
  await textOnly.uncheck();
  await ui.locator('#import').click();
  await ui.locator('#status').filter({ hasText: /Создана страница|Figma не смогла|Ошибка|Azure/ }).waitFor();
  assert.match(await ui.locator('#status').innerText(), /Создана страница #1012259/);
  let state = await page.evaluate(() => inspectDocument());
  assert.equal(state.pages, 2);
  assert.equal(state.name, '1012259 - Проверка отчёта');
  assert.deepEqual(state.text.slice(2, 4), ['Проверка отчёта', 'Автор — Анна Иванова']);
  assert.doesNotMatch(state.text.join('\n'), /Иван Петров|@example.org/);
  assert.ok(state.links.some(([caption, url]) => caption === 'Открыть в Azure DevOps' && url === task));
  assert.deepEqual(state.images, [[296,148]]);
  assert.ok(state.text.includes('1. Открыть отчёт') && state.text.includes('2. Выбрать период'));
  const inspectTable = () => page.evaluate(() => {
    const frame = figma.currentPage.children[0];
    const body = frame.children[0].children[1];
    const grid = body.children.find(n => n.layoutMode === 'GRID');
    return { frame: [frame.width, frame.layoutMode], tracks: [grid.gridColumnCount, grid.gridRowSizes.map(t => t.type)],
      cells: grid.children.map(c => [c.gridRowAnchorIndex, c.gridColumnAnchorIndex, c.gridRowSpan, c.gridColumnSpan,
        c.children.map(n => n.characters ?? n.name)]),
      wraps: grid.children[5].children[0].textAutoResize, headerFill: grid.children[0].fills, bodyFill: grid.children[2].fills };
  });
  const table = await inspectTable();
  assert.deepEqual(table.frame, [1024, 'HORIZONTAL']);
  assert.deepEqual(table.tracks, [3, ['HUG', 'HUG', 'HUG', 'HUG']]);
  assert.deepEqual(table.cells.slice(0, 5), [[0,0,1,1,['Поле']], [0,1,1,2,['Значения']], [1,0,2,1,['Дата']],
    [1,1,1,1,['']], [1,2,1,1,['До скриншота','Отчёт','После скриншота']]]);
  assert.deepEqual(table.cells[5].slice(0, 4), [2,1,1,2]);
  assert.match(table.cells[5][4][0], /^Формат даты\nДлинное значение/);
  assert.deepEqual(table.cells[6], [3,0,1,3,['Итого']]);
  assert.equal(table.wraps, 'HEIGHT');
  assert.notDeepEqual(table.headerFill, table.bodyFill);
  assert.ok(state.links.some(([caption, url]) => caption === 'Формат даты' && url === 'https://example.org/date'));
  assert.ok(state.links.some(([caption, url]) => caption === 'требования' && url === 'https://example.org/req'));
  assert.ok(state.links.some(([caption, url]) => caption === 'https://example.org/spec' && url === caption));
  assert.ok(state.links.some(([, url]) => url === 'https://outside.invalid/private.png'));
  const firstFrame = state.frameId;
  await page.evaluate(() => {
    const frame = figma.currentPage.children[0];
    frame.x = 275; frame.y = 89;
    frame.resize(800, frame.height);
    figma.createFrame().name = 'Макет дизайнера';
  });
  title = 'Обновление по ссылке';
  creator = undefined;
  await taskInput.fill(task);
  assert.equal(await pageName.isVisible(), false);
  assert.equal(await author.textContent(), '');
  await taskInput.press('Enter');
  await ui.getByText('Обновлена страница #1012259', { exact: false }).waitFor();
  state = await page.evaluate(() => inspectDocument());
  assert.deepEqual([state.frameId, state.pages, state.name], [firstFrame, 2, '1012259 - Обновление по ссылке']);
  assert.equal(await author.isVisible(), false);
  assert.ok(!state.text.some(line => line.startsWith('Автор')));
  assert.deepEqual((await inspectTable()).frame, [800, 'HORIZONTAL']);

  failDirect = true;
  await ui.locator('#import').click();
  await ui.getByText(/Figma не смогла подключиться/).waitFor();
  assert.deepEqual(await page.evaluate(() => inspectDocument()), state);
  if (shotDir) await page.locator('iframe').screenshot({ path: path.join(shotDir, 'connection.png') });

  await page.evaluate(() => { figma.openExternal = url => { window.openedTaskUrl = url; }; });
  await ui.getByRole('button', { name: 'Открыть JSON задачи в браузере' }).click();
  const apiUrl = await (await page.waitForFunction(() => window.openedTaskUrl)).jsonValue();
  assert.equal(new URL(apiUrl).pathname, '/Datagile/_apis/wit/workitems/1012259');
  title = 'Импорт из браузера';
  creator = 'Анна Иванова <author@example.org>';
  const apiTab = await context.newPage();
  const savedTask = await (await apiTab.goto(apiUrl)).json();
  const uploadJson = data => ui.locator('#file').setInputFiles({
    name: '1012259.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))
  });
  await uploadJson({ ...savedTask, url: savedTask.url.replace('azure.da.lan', 'example.org') });
  await ui.getByText('Выберите JSON одной задачи из коллекции Datagile.').waitFor();
  await uploadJson({ ...savedTask, id: 22 });
  await ui.getByText('Номер задачи в ответе Azure не совпал с запрошенным.').waitFor();
  assert.deepEqual(await page.evaluate(() => inspectDocument()), state);
  await textOnly.check();
  await uploadJson(savedTask);
  await ui.getByText('Текст задачи готов.', { exact: true }).waitFor();
  assert.equal(await pageName.inputValue(), '1012259 - Импорт из браузера');
  assert.equal(await author.innerText(), 'Автор — Анна Иванова');
  assert.equal(await description.inputValue(), copiedDescription);
  assert.deepEqual(await page.evaluate(() => inspectDocument()), state);
  await textOnly.uncheck();
  await uploadJson(savedTask);
  await ui.getByText(/Обновлена страница #1012259.*Изображений заменено ссылками/).waitFor();
  state = await page.evaluate(() => inspectDocument());
  assert.deepEqual([state.frameId, state.pages, state.name], [firstFrame, 2, '1012259 - Импорт из браузера']);
  assert.ok(state.text.includes('Автор — Анна Иванова'));
  assert.ok(state.links.some(([, url]) => url === source));

  // Installable bookmarklet is navigated as a javascript: URL in the signed-in browser tab.
  title = 'Отчёт по периодам';
  creator = { uniqueName: 'team-designer' };
  const setup = await context.newPage();
  await setup.setContent(await read('bookmark.html'));
  const bookmark = await setup.locator('a').getAttribute('href');
  const tab = await context.newPage();
  await tab.goto(task);
  const download = tab.waitForEvent('download', { timeout: 10000 });
  await tab.evaluate(href => { location.href = href; }, bookmark);
  const exported = await download;
  assert.equal(exported.suggestedFilename(), 'Azure-1012259.azure-task.json');
  packet = await fs.readFile(await exported.path());
  assert.ok(JSON.parse(packet).images[source]);
  assert.equal(JSON.parse(packet).author, 'team-designer');
  await ui.locator('#file').setInputFiles({ name: exported.suggestedFilename(), mimeType: 'application/json', buffer: packet });
  await ui.getByText('Обновлена страница #1012259', { exact: false }).waitFor();
  state = await page.evaluate(() => inspectDocument());
  assert.deepEqual([state.frameId, state.pages, state.name], [firstFrame, 2, '1012259 - Отчёт по периодам']);
  assert.deepEqual(state.text.filter(line => line.startsWith('Автор')), ['Автор — team-designer']);
  const imageWidth = (800 - 64) / 3 - 24;
  assert.deepEqual(state.images, [[imageWidth,imageWidth / 2]]);
  assert.deepEqual((await inspectTable()).cells, table.cells);
  assert.deepEqual(await page.evaluate(() => figma.currentPage.children.map(n => [n.name, n.x, n.y])), [['Описание задачи',275,89],['Макет дизайнера',0,0]]);
  assert.equal(privateReads, 3);

  failDirect = false; empty = true;
  await page.evaluate(() => { window.pageLimit = true; });
  await ui.locator('#url').fill(task.replace('1012259', '22'));
  await ui.locator('#import').click();
  await ui.getByText(/Достигнут лимит страниц/).waitFor();
  assert.equal(await pageName.inputValue(), '22 - Отчёт по периодам');
  assert.equal(await description.inputValue(), '');
  assert.equal(await ui.getByRole('button', { name: 'Копировать описание' }).isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => inspectDocument()), state);
  await page.evaluate(() => { window.pageLimit = false; });
  await ui.locator('#import').click();
  await ui.getByText('Создана страница #22', { exact: true }).waitFor();
  assert.ok((await page.evaluate(() => inspectDocument())).text.includes('Описание задачи пусто.'));
  assert.deepEqual(unexpected, []);
});

test('import offers numbered pages before writing and remembers the chosen frame', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  await page.route('https://figma.test/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.goto('https://figma.test/');
  await page.evaluate(html => { window.__html__ = html; }, await read('ui.html'));
  await page.addScriptTag({ content: await read('tests/figma-host.js') });
  const target = await page.evaluate(() => {
    figma.currentPage.name = '#1234 — другой номер';
    figma.createPage().name = '#123 — Архив';
    const target = figma.createPage();
    target.name = 'Макеты · №123 / #456';
    const design = figma.createFrame();
    target.appendChild(design);
    design.name = 'Макет'; design.x = 120; design.y = 30;
    window.pageLimit = true;
    return target.id;
  });
  await page.addScriptTag({ content: await read('code.js') });
  const ui = page.frameLocator('iframe');
  const upload = (id, title = 'Отчёт') => ui.locator('#file').setInputFiles({
    name: 'task.azure-task.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      format: 'azure-boards-figma/1', url: task.replace('1012259', String(id)), title, description: '<p>Условия</p>', images: {}
    }))
  });
  const frames = () => page.evaluate(id => figma.root.children.find(p => p.id === id).children.map(n => [n.id, n.name, n.x, n.y]), target);
  const original = await frames();
  await upload(123);
  const select = ui.getByLabel('Страница Figma');
  await select.waitFor();
  assert.equal(await ui.locator('#task-author').isVisible(), false);
  assert.deepEqual(await select.locator('option').allTextContents(), ['#123 — Архив', 'Макеты · №123 / #456']);
  await ui.getByRole('button', { name: 'Отмена', exact: true }).click();
  await ui.getByText('Импорт отменён.').waitFor();
  assert.deepEqual(await frames(), original);
  assert.deepEqual(await page.evaluate(() => [figma.root.children.length, figma.root.data.size, figma.currentPage.name]), [3, 0, '#1234 — другой номер']);

  await upload(123);
  await select.selectOption(target);
  await ui.getByRole('button', { name: 'Добавить на страницу' }).click();
  await ui.getByText('Добавлено описание #123 на странице «Макеты · №123 / #456»').waitFor();
  const first = await frames();
  assert.deepEqual(first[0], original[0]);
  assert.equal(first.length, 2);
  assert.ok(first[1][2] > 220);
  await upload(456);
  await ui.getByRole('button', { name: 'Добавить на страницу' }).click();
  await ui.getByText(/Добавлено описание #456/).waitFor();
  const both = await frames();
  assert.deepEqual(both.slice(0, 2), first);
  assert.equal(both.length, 3);
  await page.evaluate(() => { figma.currentPage.name = 'Рабочий макет'; });
  await upload(123, 'Новый заголовок');
  await ui.getByText('Обновлено описание #123 на странице «Рабочий макет»').waitFor();
  assert.deepEqual(await frames(), both);
  assert.deepEqual(await page.evaluate(() => figma.currentPage.children.slice(1).map(frame =>
    frame.children[0].children[0].children.find(n => n.name === 'Название задачи').characters)), ['Новый заголовок', 'Отчёт']);

  await page.evaluate(() => { figma.root.children[0].name = figma.root.children[1].name = 'Макеты 789'; });
  await upload(789);
  await select.waitFor();
  assert.deepEqual(await select.locator('option').allTextContents(), ['Макеты 789 (стр. 1)', 'Макеты 789 (стр. 2)']);
  await select.selectOption({ label: 'Макеты 789 (стр. 2)' });
  await page.evaluate(() => { figma.root.children[1].name = 'Архив'; });
  await ui.getByRole('button', { name: 'Добавить на страницу' }).click();
  await ui.getByText(/Выбранная страница удалена или переименована/).waitFor();
  assert.deepEqual(await page.evaluate(() => [figma.root.children.length, figma.root.children[1].children.length]), [3, 0]);
  await page.evaluate(() => { window.pageLimit = false; figma.root.children[1].name = 'Макеты 789'; });
  await upload(789);
  await ui.getByRole('button', { name: 'Создать новую' }).click();
  await ui.getByText('Создана страница #789', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => [figma.root.children.length, figma.root.children[1].children.length]), [4, 0]);
});
