// Executed in the extension's isolated world, in the selected tab's top frame.
async function createTaskPage(task) {
  if (location.origin !== 'https://www.figma.com' || location.pathname !== task.path)
    return { error: 'Вкладка открыла другой файл.' };
  if (globalThis.figazuSending) return { error: 'В этом файле уже идёт перенос.' };
  globalThis.figazuSending = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el?.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const editable = el => el?.matches('input:not([readonly]), [contenteditable="true"]');
  const text = el => el?.textContent.trim();
  const buttons = 'button,[role="button"]';
  const label = el => ['aria-label','title','data-tooltip','data-testid'].map(attr => el.getAttribute(attr) || '')
    .concat(text(el)).join('|');
  const sidebar = () => document.querySelector('[aria-label="Left sidebar"],[aria-label="Левая панель"],[data-testid="left-sidebar"],[data-testid="left-panel"]');
  const leaves = root => [...root.querySelectorAll('span,div,button,[role="treeitem"],[role="option"]')]
    .filter(el => !el.childElementCount && visible(el));
  const names = root => [...root.querySelectorAll('button[aria-label],[role="button"][aria-label],[role="row"][aria-label],[role="treeitem"][aria-label]')].filter(visible);
  const findName = (root, value) => leaves(root).find(el => text(el) === value) || names(root).find(el => el.getAttribute('aria-label') === value);
  const unique = list => list.length === 1 ? list[0] : null;

  const note = document.createElement('div');
  document.getElementById('figazu-transfer-status')?.remove();
  note.id = 'figazu-transfer-status';
  const shadow = note.attachShadow({ mode: 'closed' });
  const box = document.createElement('div'), message = document.createElement('span'), close = document.createElement('button');
  Object.assign(note.style, { position: 'fixed', bottom: '24px', right: '24px', zIndex: '2147483647' });
  Object.assign(box.style, { maxWidth: '350px', background: '#242424', color: '#fff', borderRadius: '8px',
    padding: '12px 16px', font: '14px/1.45 system-ui', boxShadow: '0 2px 12px #0004' });
  message.setAttribute('role', 'status');
  close.textContent = '×'; close.setAttribute('aria-label', 'Закрыть сообщение Figazu');
  close.style.cssText = 'float:right;background:transparent;color:white;border:0;font-size:18px;cursor:pointer;margin-left:8px';
  close.onclick = () => note.remove();
  box.append(close, message); shadow.append(box); document.body.append(note);
  message.textContent = 'Figazu готовит страницу…';

  function checkFile() {
    if (location.pathname !== task.path || document.visibilityState !== 'visible')
      throw new Error('Активная вкладка или файл изменились. Проверьте результат в выбранном файле.');
  }
  async function until(probe, timeout = 3500) {
    const end = Date.now() + timeout;
    do {
      checkFile();
      const value = probe();
      if (value) return value;
      await sleep(80);
    } while (Date.now() < end);
  }
  function addPageButton(panel) {
    const candidates = [...panel.querySelectorAll(buttons)].filter(el => visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    const named = candidates.filter(el => /(?:add|new|create)[\s_-]*(?:new[\s_-]*)?page\b|page[\s_-]+(?:add|create)\b|(?:добавить|создать) (?:новую )?страницу/i.test(label(el)));
    if (named.length) return unique(named);
    let header = leaves(panel).find(el => /^(Pages|Страницы)$/i.test(text(el)));
    for (let i = 0; header && header !== panel && i < 5; i++, header = header.parentElement) {
      const plus = candidates.filter(el => header.contains(el) &&
        (/^(\+|add|добавить)$/i.test(text(el)) || /(?:^|\|)(?:add|plus|добавить)(?:\||$)/i.test(label(el)) ||
         el.querySelector('[data-icon*="plus" i], use[href*="plus" i], [class*="icon-plus"]')));
      if (plus.length) return unique(plus);
    }
  }

  try {
    checkFile();
    const panel = sidebar();
    const add = panel && addPageButton(panel);
    const canvas = [...document.querySelectorAll('canvas')].filter(visible)
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (!add || !canvas) throw new Error('Откройте файл с правом редактирования и разверните панель Pages. Figazu не нашёл доступную кнопку создания страницы.');
    if (findName(panel, task.pageName)) throw new Error('В файле уже есть «' + task.pageName + '». Откройте её, чтобы проверить описание.');
    const defaultName = /^(?:page|страница)\s+\d+$/i;
    const before = new Set([...leaves(panel).map(text), ...names(panel).map(el => el.getAttribute('aria-label'))]);
    const isNew = name => defaultName.test(name) && !before.has(name);
    const renameField = () => {
      const el = document.activeElement;
      return editable(el) && panel.contains(el) && isNew(el.value ?? text(el)) ? el : null;
    };
    add.click();
    const created = await until(() => renameField() || leaves(panel).find(el => isNew(text(el))) ||
      names(panel).find(el => isNew(el.getAttribute('aria-label') || '')));
    if (!created) throw new Error('Figma не подтвердила добавление страницы. Проверьте права, лимит страниц и список Pages.');
    if (!editable(created)) created.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
    const input = await until(renameField);
    if (!input) throw new Error('Страница добавлена. Figazu не смог открыть её название для редактирования.');
    if (input.isContentEditable) input.textContent = task.pageName;
    else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, task.pageName);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
    if (document.activeElement === input) input.blur();
    const row = await until(() => findName(panel, task.pageName));
    if (!row) throw new Error('Figma не подтвердила новое название. Проверьте добавленную страницу в панели Pages.');
    row.click();
    await sleep(150);
    checkFile();
    if (!row.isConnected || !findName(panel, task.pageName) || !canvas.isConnected || !visible(canvas))
      throw new Error('Редактор изменился перед вставкой. Проверьте созданную страницу.');
    const hadTabIndex = canvas.hasAttribute('tabindex');
    if (!hadTabIndex) canvas.tabIndex = -1;
    canvas.focus({ preventScroll: true });
    let delivered = false;
    // Use the editor's native paste handler. Only allow the scene prepared for this transfer.
    const scene = /\(figma\)([A-Za-z0-9+/=]+)\(\/figma\)/.exec(task.html)?.[0];
    const gate = event => {
      if (scene && event.clipboardData?.getData('text/html').includes(scene)) delivered = true;
      else { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    try {
      if (scene && task.nativePaste) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([task.html], { type: 'text/html' }) })]);
          task.copied = true;
          checkFile();
          window.addEventListener('paste', gate, true);
          document.execCommand('paste');
        } catch { /* Some editors only accept a paste event with the supplied scene. */ }
        finally { window.removeEventListener('paste', gate, true); }
      }
      if (!delivered) {
        checkFile();
        const data = new DataTransfer();
        data.setData('text/html', task.html);
        canvas.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
      }
    } finally { if (!hadTabIndex) canvas.removeAttribute('tabindex'); }
    const layer = await until(() => findName(panel, task.layerName), 4500);
    if (!layer) throw new Error('Страница «' + task.pageName + '» создана. Проверьте холст.' +
      (task.copied ? ' Если он пуст, нажмите Ctrl+V (на Mac ⌘V), чтобы вставить подготовленную карточку.' :
        ' Если он пуст, используйте «Скопировать для Figma» в расширении и вставьте карточку на холст.'));
    message.textContent = 'Готово. Страница «' + task.pageName + '» создана.';
    return { ok: true };
  } catch (error) {
    message.textContent = error.message;
    return { error: error.message };
  } finally { globalThis.figazuSending = false; }
}
