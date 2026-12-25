const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const read = name => fs.readFile(path.join(__dirname, '..', name), 'utf8');

test('page rule scans, deduplicates, resumes, changes assignee and stops an in-flight import', { timeout: 60000 }, async t => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  const errors = [], queries = [], reads = [];
  page.on('pageerror', error => errors.push(error.message));
  let ids = [401], offline = false, failSecondBatch = false, failTitles = false, release;
  await page.route('https://figma.test/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.route('https://azure.da.lan/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.endsWith('/wiql')) {
      assert.equal(req.method(), 'POST');
      assert.equal(url.pathname, '/Datagile/GIS%20BIOM/_apis/wit/wiql');
      assert.equal(url.searchParams.get('$top'), '200');
      const { query } = req.postDataJSON();
      queries.push(query);
      if (offline) return route.fulfill({ status: 401, body: '' });
      const cursor = Number(query.match(/\[System.Id\] > (\d+) ORDER BY \[System.Id\] ASC/)[1]);
      if (failSecondBatch && cursor) return route.fulfill({ status: 503, body: '' });
      return route.fulfill({ json: { workItems: ids.filter(id => id > cursor).slice(0, 200).map(id => ({ id })) } });
    }
    if (url.pathname.endsWith('/workitems')) {
      assert.ok(url.searchParams.get('fields').split(',').includes('System.CreatedBy'));
      if (failTitles) return route.fulfill({ status: 503, body: '' });
      const sample = url.searchParams.get('ids').split(',').map(Number);
      assert.ok(sample.length <= 3);
      return route.fulfill({ json: { value: sample.map(id => ({ id, fields: {
        'System.CreatedBy': 'Анна Иванова <author@example.org>',
        'System.Title': id === 401 ? 'Обновить фильтры отчёта' : 'Пример ' + id } })) } });
    }
    const id = Number(url.pathname.split('/').pop());
    reads.push(id);
    if (id === 404) await new Promise(resolve => { release = resolve; });
    return route.fulfill({ json: { id, fields: { 'System.Title': 'Задача ' + id,
      'System.CreatedBy': { displayName: 'Анна Иванова' },
      'System.Description': '<table><tr><th>Поле</th><td>Дата</td></tr></table>' } } });
  });
  await page.goto('https://figma.test/');
  // Playwright's page clock does not reach the opaque srcdoc frame. Drive only its poll timer.
  const clock = `<script>
    const timers = new Map(), nativeSet = window.setTimeout, nativeClear = window.clearTimeout;
    let fakeId = -1;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms !== 30000) return nativeSet(fn, ms, ...args);
      timers.set(--fakeId, fn);
      return fakeId;
    };
    window.clearTimeout = id => { if (!timers.delete(id)) nativeClear(id); };
    window.tickPoll = () => {
      const due = [...timers.values()];
      timers.clear();
      due.forEach(fn => fn());
    };
  </script>`;
  await page.evaluate(html => { window.__html__ = html; }, (await read('ui.html')).replace('<script>', clock + '<script>'));
  await page.addScriptTag({ content: await read('tests/figma-host.js') });
  const runHost = async () => page.addScriptTag({ content: '(() => {' + (await read('code.js')) + '})();' });
  await runHost();
  const ui = page.frameLocator('iframe');
  const tick = () => ui.locator('body').evaluate(() => window.tickPoll());
  async function status(text) {
    const output = ui.locator('#rule-status');
    try { await output.filter({ hasText: text }).waitFor(); }
    catch (error) {
      throw new Error('Expected "' + text + '", got "' + await output.textContent() +
        '" after ' + queries.length + ' queries. Page errors: ' + errors.join(', '), { cause: error });
    }
  }
  const reopen = async () => {
    await page.locator('iframe').evaluate(el => el.remove());
    await runHost();
  };
  await ui.getByRole('button', { name: 'Автосоздание' }).click();
  await ui.getByLabel('Проект Azure Boards').fill('GIS BIOM');
  await ui.locator('#preview-rule').click();
  await ui.getByText('#401 — Обновить фильтры отчёта', { exact: true }).waitFor();
  assert.equal(await ui.locator('#preview-list .task-author').innerText(), 'Автор — Анна Иванова');
  if (process.env.PLUGIN_SCREENSHOT_DIR) {
    await fs.mkdir(process.env.PLUGIN_SCREENSHOT_DIR, { recursive: true });
    await page.locator('iframe').screenshot({ path: path.join(process.env.PLUGIN_SCREENSHOT_DIR, 'rule-preview.png') });
  }
  await ui.locator('#back-fields').click();
  assert.equal(await ui.locator('#rule-preview').isVisible(), false);
  failTitles = true;
  await ui.locator('#preview-rule').click();
  await ui.locator('#preview-list li').filter({ hasText: /^#401$/ }).waitFor();
  failTitles = false;
  assert.equal(await ui.locator('#include-existing').isChecked(), false);
  assert.deepEqual(await page.evaluate(() => [figma.clientStorage.values.size, figma.root.children.length]), [0, 1]);
  ids = [401, 402]; // A second pre-existing match arrives between preview and activation.
  await ui.getByRole('button', { name: 'Включить правило' }).click();
  await status('Подходящих задач: 2. Создано страниц: 0.');
  assert.match(queries[0], /\[System.TeamProject\] = @project AND \[System.AssignedTo\] = @Me AND \[System.WorkItemType\] = 'Task' AND \[System.State\] = 'New'/);
  assert.deepEqual(await page.evaluate(() => [figma.currentPage.name, ...figma.root.children.map(p => p.name)]),
    ['PAGE', 'PAGE']);

  // A partial snapshot must not erase baseline IDs on later pages.
  ids = Array.from({ length: 200 }, (_, i) => i + 1);
  failSecondBatch = true;
  await tick();
  await status('HTTP 503');
  failSecondBatch = false;
  ids = [401, 402];
  await reopen();
  await status('Подходящих задач: 2. Создано страниц: 0.');
  assert.deepEqual(reads, []);
  ids = [402]; // The next complete check observes 401 leaving the condition.
  await tick();
  await status('Подходящих задач: 1. Создано страниц: 0.');
  ids = [401, 402];
  await tick();
  await status('Подходящих задач: 2. Создано страниц: 1.');
  assert.equal(await page.evaluate(() => figma.root.children[1].name), '401 - Задача 401');
  assert.ok((await page.evaluate(() => inspectDocument())).text.includes('Автор — Анна Иванова'));
  assert.deepEqual(await page.evaluate(() => {
    const frame = figma.root.children[1].children[0];
    const grid = frame.children[0].children[1].children[0];
    return [frame.width, grid.layoutMode, ...grid.children.map(cell => cell.children[0].characters)];
  }), [1024, 'GRID', 'Поле', 'Дата']);

  // Simulate a matching older work item, and two hundred already imported items.
  await page.evaluate(() => {
    for (let id = 1; id <= 200; id++)
      figma.root.setPluginData('azurePage-' + encodeURIComponent('https://azure.da.lan/datagile/' + id), 'imported');
    figma.root.children[1].name = 'Своё название';
  });
  ids = [...Array.from({ length: 200 }, (_, i) => i + 1), 400, 401];
  await tick();
  await status('Подходящих задач: 202. Создано страниц: 1.');
  assert.match(queries.at(-1), /\[System.Id\] > 200 /);
  assert.deepEqual(reads, [401, 400]);
  assert.equal(await page.evaluate(() => figma.root.children[1].name), 'Своё название');

  ids = [400, 401];
  await reopen();
  await status('Создано страниц: 0');
  await ui.getByRole('button', { name: 'Изменить' }).click();
  assert.equal(await ui.locator('#rule-project').inputValue(), 'GIS BIOM');
  await ui.getByLabel('Кому назначена задача').selectOption('person');
  await ui.getByLabel('Имя или email в Azure').fill("Игнат О'Нил");
  await ui.getByLabel('Тип задачи').fill('Bug');
  await ui.getByLabel('Статус', { exact: true }).fill('Active');
  ids = [403];
  await ui.locator('#preview-rule').click();
  await ui.locator('#rule-preview').waitFor();
  await ui.locator('#include-existing').check();
  offline = true; // Working rule survives a connection failure while applying the draft.
  await ui.getByRole('button', { name: 'Применить условия' }).click();
  await ui.locator('#draft-status').filter({ hasText: 'Azure запросил корпоративный вход' }).waitFor();
  assert.equal(await ui.locator('body').evaluate(async () => (await requestHost('get-rule')).rule.assignee), 'me');
  assert.match(queries.at(-1), /\[System.AssignedTo\] = "Игнат О'Нил" AND \[System.WorkItemType\] = 'Bug' AND \[System.State\] = 'Active'/);
  offline = false;
  await ui.getByRole('button', { name: 'Применить условия' }).click();
  await status('Создано страниц: 1');
  await ui.locator('#last-page').filter({ hasText: '403 - Задача 403' }).waitFor();
  await tick();
  await status('Создано страниц: 0');
  assert.equal(await ui.locator('#open-result').innerText(), '403 - Задача 403');
  assert.equal(await ui.locator('#last-author').innerText(), 'Автор — Анна Иванова');
  if (process.env.PLUGIN_SCREENSHOT_DIR) {
    await fs.mkdir(process.env.PLUGIN_SCREENSHOT_DIR, { recursive: true });
    await page.locator('iframe').screenshot({ path: path.join(process.env.PLUGIN_SCREENSHOT_DIR, 'page-rule.png') });
  }
  ids = [470, 471, 472];
  await page.evaluate(() => { window.pageLimit = true; });
  await tick();
  await status('лимит страниц');
  await ui.locator('#edit-rule').click();
  await ui.locator('#cancel-edit').click();
  assert.equal(await ui.locator('#cadence').isVisible(), false);
  assert.deepEqual(reads.slice(-1), [470]);
  const atLimit = queries.length;
  await tick();
  assert.equal(queries.length, atLimit);
  assert.ok(!reads.includes(471));
  ids = [];
  await page.evaluate(() => { window.pageLimit = false; });
  await ui.locator('#check-now').click();
  await status('Подходящих задач: 0.');
  await ui.locator('#open-result').click();
  await page.waitForFunction(() => figma.currentPage.name === '403 - Задача 403');
  ids = [404];
  const readInFlight = page.waitForRequest(req => req.url().includes('workitems/404?'));
  await tick();
  await readInFlight;
  await ui.getByRole('button', { name: 'Остановить' }).click();
  await ui.getByRole('heading', { name: 'Правило остановлено' }).waitFor();
  const pending = page.waitForResponse(response => response.url().includes('workitems/404?'));
  release();
  await pending;
  await reopen();
  await ui.getByRole('button', { name: 'Автосоздание' }).click();
  await ui.getByRole('heading', { name: 'Правило остановлено' }).waitFor();
  const calls = queries.length;
  await tick();
  assert.equal(queries.length, calls);
  assert.equal(await page.evaluate(() => figma.root.children.length), 4);
  // A duplicate inherits the saved rule. Reconfiguring one file must not affect its sibling.
  const sibling = await page.evaluate(() => [...figma.root.data]);
  await ui.locator('#edit-rule').click();
  await ui.locator('#rule-state').fill('Resolved');
  ids = [];
  await ui.locator('#preview-rule').click();
  await ui.getByText('Сейчас совпадений нет.', { exact: false }).waitFor();
  await ui.locator('#save-rule').click();
  await status('Подходящих задач: 0.');
  await page.evaluate(entries => { figma.root.data = new Map(entries); }, sibling);
  await reopen();
  await ui.locator('#auto-mode').click();
  await ui.getByRole('heading', { name: 'Правило остановлено' }).waitFor();
  assert.match(await ui.locator('#active-summary').innerText(), /Active/);

  // The previous release kept an enabled rule in clientStorage without a starting baseline.
  await page.evaluate(() => {
    figma.root.data = new Map([['azureRuleFile', 'legacy']]);
    figma.clientStorage.values.set('azureRule-legacy', { enabled: true, project: 'GIS BIOM', type: 'Task',
      state: 'New', assignee: 'me', person: '' });
  });
  ids = [405];
  await reopen();
  await status('Создано страниц: 1');
  assert.deepEqual(reads.slice(-1), [405]);
  await page.evaluate(() => { figma.createPage().name = 'Черновики · №406'; });
  ids = [405, 406, 407];
  await tick();
  await status('Подходящих задач: 3. Создано страниц: 1.');
  assert.deepEqual(reads.slice(-2), [405, 407]);
  assert.equal(await ui.locator('#review-task').inputValue(), '406');
  await tick();
  await status('Подходящих задач: 3. Создано страниц: 0.');
  assert.ok(!reads.includes(406));
  const count = await page.evaluate(() => figma.root.children.length);
  await ui.getByRole('button', { name: 'Выбрать страницу' }).click();
  await ui.getByRole('button', { name: 'Добавить на страницу' }).click();
  await ui.getByText('Добавлено описание #406 на странице «Черновики · №406»').waitFor();
  await ui.locator('#auto-mode').click();
  await ui.locator('#check-now').click();
  await status('Подходящих задач: 3. Создано страниц: 0.');
  assert.equal(await ui.locator('#rule-choices').isVisible(), false);
  assert.deepEqual(await page.evaluate(() => [figma.root.children.length, figma.currentPage.name]), [count, 'Черновики · №406']);
  assert.deepEqual(errors, []);
});
