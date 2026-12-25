const POLL_MS = 30000;
const PAGE_SIZE = 200;
let savedRule = null;
let activeRuleVersion = 0;
let scanGeneration = 0;
let nextScan;
let draftGeneration = 0;
let preview = null;
let saving = false;
let pausedByLimit = false;
let pausedForLogin = false;
let requestId = 0;
const replies = new Map();

function requestHost(type, values = {}) {
  return new Promise((resolve, reject) => {
    replies.set(++requestId, { resolve, reject });
    send({ type, ...values, requestId });
  });
}

window.addEventListener('message', e => {
  if (e.source !== parent) return;
  const msg = e.data?.pluginMessage;
  if (msg?.type !== 'rule-reply') return;
  const waiting = replies.get(msg.requestId);
  if (!waiting) return;
  replies.delete(msg.requestId);
  if (msg.error) waiting.reject(Object.assign(new Error(msg.error), { code: msg.code }));
  else waiting.resolve(msg.value);
});

function showMode(auto) {
  field('manual-panel').hidden = auto;
  field('auto-panel').hidden = !auto;
  field('manual-mode').setAttribute('aria-pressed', String(!auto));
  field('auto-mode').setAttribute('aria-pressed', String(auto));
  if (auto && !field('rule-project').value && field('url').value) {
    try {
      const task = taskIdentity(field('url').value);
      const path = new URL(task.url).pathname.slice(new URL(collection).pathname.length);
      const project = path.split('/')[0];
      if (project && !project.startsWith('_')) field('rule-project').value = decodeURIComponent(project);
    } catch { /* A partial manual URL need not identify a project yet. */ }
  }
}
field('manual-mode').onclick = () => showMode(false);
field('auto-mode').onclick = () => showMode(true);

function report(id, message, error = false) {
  const output = field(id);
  output.textContent = message;
  output.dataset.error = String(error);
}

function togglePerson() {
  const named = field('rule-assignee').value === 'person';
  field('person-row').hidden = !named;
  field('rule-person').disabled = !named;
  field('rule-person').required = named;
}
field('rule-assignee').onchange = togglePerson;

function literal(value) {
  // WIQL accepts either delimiter. Keep the entire value inside one literal.
  const quote = value.includes("'") ? '"' : "'";
  if (!value || value.includes(quote) || /[\x00-\x1f]/.test(value)) {
    throw new Error('Заполните условия правила. В одном значении можно использовать только один вид кавычек.');
  }
  return quote + value + quote;
}

function readRule() {
  const rule = { enabled: true, project: field('rule-project').value.trim(), assignee: field('rule-assignee').value,
    person: field('rule-assignee').value === 'person' ? field('rule-person').value.trim() : '',
    type: field('rule-type').value.trim(), state: field('rule-state').value.trim() };
  if (!rule.project || /[\\/]/.test(rule.project) || /^\.{1,2}$/.test(rule.project)) {
    throw new Error('Укажите название проекта Azure, например GIS BIOM.');
  }
  queryFor(rule, 0);
  return rule;
}

function queryFor(rule, afterId) {
  const who = rule.assignee === 'me' ? '@Me' : literal(rule.person);
  return 'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project' +
    ' AND [System.AssignedTo] = ' + who + ' AND [System.WorkItemType] = ' + literal(rule.type) +
    ' AND [System.State] = ' + literal(rule.state) + ' AND [System.Id] > ' + afterId + ' ORDER BY [System.Id] ASC';
}

async function matchingIds(rule, projectUrl, afterId) {
  const { workItems } = await azureJson(projectUrl + '_apis/wit/wiql?api-version=5.0&$top=' + PAGE_SIZE, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: queryFor(rule, afterId) })
  });
  if (!Array.isArray(workItems)) throw new Error('Azure вернул ответ без списка задач.');
  const ids = workItems.map(item => item.id);
  if (!ids.every((id, i) => Number.isSafeInteger(id) && id > (i ? ids[i - 1] : afterId))) {
    throw new Error('Azure вернул некорректный список задач.');
  }
  return ids;
}

function scanError(error) {
  return error instanceof TypeError || error.name === 'TimeoutError'
    ? 'Нет соединения с Azure. Проверьте VPN и доступ к Azure из Figma.' : error.message;
}

// Gather a complete snapshot before changing the baseline or writing any pages.
async function snapshot(rule, current) {
  const projectUrl = collection + encodeURIComponent(rule.project) + '/';
  const ids = [], pending = [], choices = [];
  let cursor = 0;
  while (current()) {
    const batch = await matchingIds(rule, projectUrl, cursor);
    if (!current()) return null;
    if (batch.length) {
      const tasks = batch.map(id => ({ id, key: collection.toLowerCase() + id }));
      const states = await requestHost('task-statuses', { tasks });
      if (!current()) return null;
      ids.push(...batch);
      pending.push(...batch.filter((id, i) => states[i] !== 'imported'));
      choices.push(...batch.filter((id, i) => states[i] === 'choose'));
    }
    if (batch.length < PAGE_SIZE) return { ids, pending, choices, projectUrl };
    cursor = batch[batch.length - 1];
  }
  return null;
}

async function exampleTasks(ids) {
  if (!ids.length) return [];
  const data = await azureJson(collection + '_apis/wit/workitems?ids=' + ids.join(',') +
    '&fields=System.Title,System.CreatedBy&errorPolicy=Omit&api-version=5.0');
  if (!Array.isArray(data.value)) throw new Error('Azure вернул ответ без списка задач.');
  const fields = new Map(data.value.map(item => [item.id, item.fields]));
  return ids.map(id => ({ id, title: fields.get(id)?.['System.Title'], author: authorName(fields.get(id)?.['System.CreatedBy']) }));
}

function summary(rule) {
  return [rule.project, rule.assignee === 'me' ? 'Назначено мне' : rule.person, rule.type, rule.state].join(' · ');
}

function lastPage(rule) {
  const page = rule.lastPage;
  field('last-page').hidden = !page?.id;
  field('open-result').textContent = page?.id ? taskPageName(page) : '';
  field('last-author').textContent = authorLabel(page?.author);
}

function monitorState() {
  field('rule-heading').textContent = !savedRule.enabled ? 'Правило остановлено' : pausedByLimit ? 'Достигнут лимит страниц' : pausedForLogin ? 'Требуется вход в Azure' : 'Правило включено';
  field('cadence').hidden = !savedRule.enabled || pausedByLimit || pausedForLogin;
}

function showMonitor() {
  field('rule-editor').hidden = true;
  field('rule-monitor').hidden = false;
  monitorState();
  field('active-summary').textContent = summary(savedRule);
  field('edit-rule').textContent = savedRule.enabled ? 'Изменить' : 'Настроить и включить';
  field('edit-rule').className = savedRule.enabled ? 'secondary' : 'primary';
  field('check-now').hidden = field('stop-rule').hidden = !savedRule.enabled;
  lastPage(savedRule);
}

function resetPreview() {
  draftGeneration++;
  preview = null;
  field('rule-preview').hidden = true;
  field('rule-conditions').hidden = false;
  field('preview-rule').disabled = false;
  field('include-existing').checked = false;
  report('draft-status', '');
}

function editRule() {
  resetPreview();
  if (savedRule) {
    for (const key of ['project', 'assignee', 'person', 'type', 'state']) field('rule-' + key).value = savedRule[key] || '';
  }
  togglePerson();
  field('rule-editor').hidden = false;
  field('rule-monitor').hidden = true;
  field('edit-note').hidden = !savedRule?.enabled;
  field('cancel-edit').hidden = !savedRule;
}

function describeStart() {
  const effect = field('include-existing').checked
    ? 'По текущей проверке к созданию: ' + preview.matches.pending.length + '.'
    : 'Страницы появятся только для новых совпадений.';
  field('start-effect').textContent = effect + ' Проверка каждые 30 секунд, пока открыт плагин.';
  field('save-rule').textContent = savedRule?.enabled ? 'Применить условия' : 'Включить правило';
}

async function checkDraft() {
  if (field('preview-rule').disabled || !field('rule-form').reportValidity()) return;
  retryAfterLogin = null;
  const gen = ++draftGeneration;
  const current = () => gen === draftGeneration;
  field('preview-rule').disabled = true;
  report('draft-status', 'Ищем совпадения в Azure…');
  try {
    const rule = readRule();
    const matches = await snapshot(rule, current);
    if (!matches) return;
    const ids = (matches.pending.length ? matches.pending : matches.ids).slice(-3).reverse();
    let examples;
    try { examples = await exampleTasks(ids); }
    catch (error) {
      if (error.code === 'AZURE_LOGIN') throw error;
      examples = ids.map(id => ({ id }));
    }
    if (!current()) return;
    preview = { rule, matches };
    field('preview-conditions').textContent = summary(rule);
    field('preview-summary').textContent = matches.ids.length
      ? 'Подходящих задач: ' + matches.ids.length + '. Уже импортировано: ' + (matches.ids.length - matches.pending.length) + '.'
      : 'Сейчас совпадений нет. Правило можно включить для будущих задач.';
    const list = field('preview-list');
    list.replaceChildren();
    for (const { id, title, author } of examples) {
      const li = document.createElement('li');
      const name = document.createElement('div');
      name.textContent = name.title = '#' + id + (title ? ' — ' + title : '');
      li.append(name);
      if (author) {
        const byline = document.createElement('div');
        byline.className = 'task-author';
        byline.textContent = byline.title = authorLabel(author);
        li.append(byline);
      }
      list.appendChild(li);
    }
    field('rule-conditions').hidden = true;
    field('rule-preview').hidden = false;
    describeStart();
    report('draft-status', '');
    field('preview-heading').focus();
  } catch (error) {
    if (current()) {
      if (error.code === 'AZURE_LOGIN') retryAfterLogin = 'draft';
      report('draft-status', scanError(error), true);
    }
  } finally {
    if (current()) field('preview-rule').disabled = false;
  }
}

function cancelScan() {
  clearTimeout(nextScan);
  scanGeneration++;
  showReviewTasks([]);
}

function showReviewTasks(ids) {
  const select = field('review-task');
  const previous = select.value;
  select.replaceChildren(...ids.map(id => new Option('#' + id, String(id))));
  if (ids.includes(Number(previous))) select.value = previous;
  field('rule-choices').hidden = !ids.length;
}

function removeReviewedTask(id) {
  const select = field('review-task');
  for (const option of select.options) {
    if (option.value === String(id)) { option.remove(); break; }
  }
  field('rule-choices').hidden = !select.length;
}

field('review-pages').onclick = () => {
  setTextOnly(false);
  field('url').value = field('review-task').value;
  importTask();
};

async function checkpoint(rule, version, changes) {
  await requestHost('rule-progress', { ruleVersion: version, progress: changes });
  Object.assign(rule, changes);
}

async function scan(initial) {
  clearTimeout(nextScan);
  const rule = savedRule, version = activeRuleVersion, gen = ++scanGeneration;
  const current = () => gen === scanGeneration;
  let blocked = false, created = 0, failed = 0, firstError = '';
  field('check-now').disabled = true;
  pausedByLimit = false;
  pausedForLogin = false;
  monitorState();
  report('rule-status', 'Проверяем задачи…');
  try {
    const matches = initial || await snapshot(rule, current);
    if (!matches || !current()) return;
    const pending = new Set(matches.pending);
    const baseline = rule.ignoredIds || [];
    const remaining = baseline.filter(id => pending.has(id));
    if (remaining.length !== baseline.length) {
      await checkpoint(rule, version, { ignoredIds: remaining });
      if (!current()) return;
    }
    for (const id of remaining) pending.delete(id);
    const choices = matches.choices.filter(id => pending.has(id));
    showReviewTasks(choices);
    for (const id of choices) pending.delete(id);
    for (const id of pending) {
      if (!current()) return;
      try {
        report('rule-status', 'Готовим страницу для задачи #' + id + '…');
        const item = await readTask(matches.projectUrl + '_workitems/edit/' + id);
        if (!current()) return;
        const prepared = await prepareImport(item);
        if (!current()) return;
        const result = await requestHost('auto-import', { ...prepared, ruleVersion: version });
        if (!current()) return;
        if (result.choices) {
          const select = field('review-task');
          select.add(new Option('#' + id, String(id)));
          field('rule-choices').hidden = false;
        } else if (!result.skipped) {
          created++;
          await checkpoint(rule, version, { lastPage: { id, title: item.title, author: item.author } });
          if (current()) lastPage(rule);
        }
      } catch (error) {
        if (error.code === 'PAGE_LIMIT') { blocked = true; throw error; }
        if (error.code === 'AZURE_LOGIN') throw error;
        failed++;
        if (!firstError) firstError = '#' + id + ' — ' + scanError(error);
      }
    }
    if (current()) {
      const time = new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
      const result = 'Подходящих задач: ' + matches.ids.length + '. Создано страниц: ' + created + '.';
      report('rule-status', 'Проверено в ' + time + '. ' + result + (failed ? ' Ошибок: ' + failed + '. ' + firstError : ''), !!failed);
    }
  } catch (error) {
    if (current()) {
      pausedByLimit = blocked;
      pausedForLogin = error.code === 'AZURE_LOGIN';
      monitorState();
      report('rule-status', blocked ? 'Достигнут лимит страниц Figma. Освободите страницу и нажмите «Проверить сейчас».' :
        scanError(error) + (pausedForLogin ? ' Проверка приостановлена до входа.' : ' Повторим через 30 секунд.'), true);
    }
  } finally {
    if (current()) {
      field('check-now').disabled = false;
      if (!blocked && !pausedForLogin) nextScan = setTimeout(() => scan(), POLL_MS);
    }
  }
}

function lockSave(locked) {
  saving = locked;
  for (const id of ['save-rule', 'back-fields', 'cancel-edit', 'include-existing', 'stop-rule', 'edit-rule']) field(id).disabled = locked;
}

// Keep the working rule running until its replacement has connected to Azure and been saved.
async function activate() {
  if (saving || !preview) return;
  lockSave(true);
  report('draft-status', 'Проверяем задачи перед включением…');
  try {
    const rule = { ...preview.rule };
    const matches = await snapshot(rule, () => true);
    rule.ignoredIds = field('include-existing').checked ? [] : matches.pending;
    if (savedRule?.lastPage) rule.lastPage = savedRule.lastPage;
    const { version } = await requestHost('set-rule', { rule });
    cancelScan();
    savedRule = rule;
    activeRuleVersion = version;
    showMonitor();
    field('rule-heading').focus();
    scan(matches);
  } catch (error) { report('draft-status', scanError(error), true); }
  finally { lockSave(false); }
}

async function stopRule() {
  if (saving) return;
  lockSave(true);
  cancelScan();
  field('check-now').disabled = true;
  try {
    const rule = { ...savedRule, enabled: false };
    const { version } = await requestHost('set-rule', { rule });
    savedRule = rule;
    activeRuleVersion = version;
    showMonitor();
    report('rule-status', '');
    field('edit-rule').focus();
  } catch (error) {
    report('rule-status', error.message, true);
    nextScan = setTimeout(() => scan(), POLL_MS);
  } finally {
    lockSave(false);
    field('check-now').disabled = false;
  }
}

field('preview-rule').onclick = checkDraft;
field('rule-conditions').oninput = resetPreview;
field('include-existing').onchange = describeStart;
field('back-fields').onclick = () => { resetPreview(); field('rule-project').focus(); };
field('save-rule').onclick = activate;
field('check-now').onclick = () => scan();
field('edit-rule').onclick = () => { editRule(); field('rule-project').focus(); };
field('cancel-edit').onclick = () => { resetPreview(); showMonitor(); field('edit-rule').focus(); };
field('stop-rule').onclick = stopRule;
field('open-result').onclick = async () => {
  try { await requestHost('open-result', { key: collection.toLowerCase() + savedRule.lastPage.id }); }
  catch (error) { report('rule-status', error.message, true); }
};
field('rule-form').onkeydown = e => {
  if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && !e.isComposing) {
    e.preventDefault();
    checkDraft();
  }
};

async function restoreRule() {
  try {
    const { rule, version } = await requestHost('get-rule');
    savedRule = rule || null;
    activeRuleVersion = version;
    if (rule) {
      showMonitor();
      if (rule.enabled) {
        showMode(true);
        scan();
      }
    } else editRule();
  } catch (error) {
    editRule();
    report('draft-status', error.message, true);
  }
}
restoreRule();
