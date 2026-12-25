import { mountCard, taskSvg } from './card.js';
import { figmaScene, figmaHtml, figmaFile } from './figma.js';

const extension = globalThis.browser ?? globalThis.chrome;
const pasteKey = navigator.platform.startsWith('Mac') ? '⌘V' : 'Ctrl+V';
const task = document.getElementById('task');
const status = document.getElementById('status');
const copy = document.getElementById('copy');
const save = document.getElementById('save');
const saveFig = document.getElementById('save-fig');
const choose = document.getElementById('choose');
const target = document.getElementById('target');
const destination = document.getElementById('destination');
const sendTask = document.getElementById('send-task');
let targets = [];
let tabId, source, prepared;

function enable(value) { choose.disabled = sendTask.disabled = target.disabled = copy.disabled = save.disabled = saveFig.disabled = !value; }

function showAuthor(name) {
  document.getElementById('author').textContent = name ? 'Автор — ' + name : '';
}

choose.onclick = async () => {
  enable(false);
  destination.hidden = true;
  try {
    targets = await extension.tabs.query({ url: ['https://www.figma.com/design/*', 'https://www.figma.com/file/*'] });
    if (!targets.length) throw new Error('Откройте файл Figma Design в этом браузере, разрешите Figazu доступ к www.figma.com и повторите поиск.');
    target.replaceChildren(...targets.map(tab => new Option(targets.some(other => other !== tab && other.title === tab.title)
      ? tab.title + ' · вкладка ' + tab.id : tab.title, String(tab.id))));
    destination.hidden = false;
    status.textContent = '';
    target.focus();
  } catch (error) { status.textContent = error.message; }
  finally { enable(true); }
};

async function identify() {
  const [tab] = await extension.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;
  try { source = await extension.tabs.sendMessage(tabId, { type: 'identify' }); }
  catch { /* No reader in this tab yet. */ }
  if (!source?.id) {
    try {
      await extension.scripting.executeScript({ target: { tabId }, files: ['rich-text.js', 'azure.js', 'confluence.js', 'source.js'] });
      source = await extension.tabs.sendMessage(tabId, { type: 'identify' });
    } catch { /* Access may be restricted on this page. */ }
  }
  if (!source?.id) {
    task.textContent = 'Откройте задачу Azure Boards или страницу Confluence';
    status.textContent = 'Для Azure Boards нужна задача из коллекции Datagile. Если страница уже открыта, разрешите Figazu доступ к сайту и обновите вкладку.';
    return;
  }
  task.textContent = source.kind === 'confluence' ? (source.selection ? 'Фрагмент Confluence' : 'Страница Confluence') +
    ' · ' + (source.title || source.id) : 'Задача #' + source.id;
  enable(true);
  if (source.kind === 'azure') {
    try {
      const result = await extension.tabs.sendMessage(tabId, { type: 'author', id: source.id, url: source.url });
      if (!prepared) showAuthor(result?.author);
    } catch { /* Author preview is optional. Export will request the task again. */ }
  }
}

async function prepare(mode) {
  const { id, selection } = source;
  const wiki = source.kind === 'confluence';
  const current = await extension.tabs.sendMessage(tabId, { type: 'identify' });
  if (current?.id !== id || (wiki && current.url !== source.url)) throw new Error('Открыта другая страница. Снова нажмите Figazu.');
  if (wiki && current.selection !== selection) throw new Error('Выделение изменилось. Снова нажмите Figazu, чтобы проверить, что будет скопировано.');
  if (wiki || prepared?.url !== current.url) {
    status.textContent = 'Читаем текст и изображения…';
    const result = await extension.tabs.sendMessage(tabId, { type: 'export', id, url: current.url, selection });
    if (result.error) throw new Error(result.error);
    const card = await mountCard(result);
    prepared?.card.remove();
    const name = wiki ? 'Confluence — ' + result.title : '#' + id + ' — ' + result.title;
    prepared = { card, name, pageName: wiki ? result.title.trim() : id + ' - ' + result.title.trim(), url: result.url, svg: taskSvg(card, name), missing: result.missing };
    if (!wiki) showAuthor(result.author);
  }
  if (mode !== 'svg' && !prepared.scene) prepared.scene = await figmaScene(prepared.card, prepared.name);
  if (mode === 'copy') return { ...prepared, html: figmaHtml(prepared.scene) };
  if (mode !== 'send') return prepared;
  const { scene, name } = prepared;
  const canvas = scene.nodeChanges.find(node => node.type === 'CANVAS');
  const root = scene.nodeChanges.find(node => node.type === 'FRAME' && node.parentIndex?.guid.localID === canvas.guid.localID);
  if (!root) throw new Error('Не удалось собрать фрейм описания.');
  const layerName = wiki ? name : 'Описание задачи #' + id;
  const html = figmaHtml({ ...scene, nodeChanges: scene.nodeChanges.map(node => node === root ? { ...node, name: layerName } : node) });
  return { ...prepared, layerName, html };
}

async function copyWhenReady(payload) {
  // WebKit requires write() during the click, even when the images are still loading.
  try {
    const packet = new ClipboardItem({
      'text/html': payload.then(data => new Blob([data.html], { type: 'text/html' })),
      'text/plain': payload.then(data => new Blob([data.svg], { type: 'text/plain' }))
    });
    await navigator.clipboard.write([packet]);
    return true;
  } catch { return false; }
}

async function transfer(mode) {
  enable(false);
  try {
    const pending = prepare(mode);
    const writing = mode === 'copy' || mode === 'send' ? copyWhenReady(pending) : false;
    const [{ svg, missing, name, html, layerName, pageName, scene }, copied] = await Promise.all([pending, writing]);
    if (mode === 'send') {
      const selected = targets[target.selectedIndex];
      if (!selected) throw new Error('Выберите файл Figma.');
      status.textContent = 'Открываем выбранный файл…';
      const result = await extension.runtime.sendMessage({ type: 'send-page', tabId: selected.id, url: selected.url,
        pageName, layerName, html, copied });
      if (!result?.ok) throw new Error(result?.error || 'Редактор не подтвердил перенос.');
      status.textContent = 'Описание добавлено на страницу «' + pageName + '».';
    } else if (mode === 'copy') {
      if (!copied) throw new Error('Браузер не смог записать в буфер. Скачайте .fig со ссылками и импортируйте его в Figma.');
      status.textContent = 'Скопировано. На холсте Figma нажмите ' + pasteKey + '.';
    } else {
      const link = document.createElement('a');
      const file = mode === 'fig' ? await figmaFile(scene, name) : new Blob([svg], { type: 'image/svg+xml' });
      const handle = URL.createObjectURL(file);
      link.href = handle;
      link.download = (source.kind === 'confluence' ? 'Confluence-' : 'Azure-') + source.id + '.' + mode;
      link.click();
      setTimeout(() => URL.revokeObjectURL(handle), 60000);
      status.textContent = mode === 'fig' ? 'Импортируйте скачанный .fig через список файлов Figma.' : 'SVG сохранён. Ссылки можно открыть в браузере.';
    }
    if (missing) status.textContent += ' Недоступных изображений: ' + missing + '. В макете указаны подписи и доступные ссылки.';
  } catch (error) {
    status.textContent = error.message.includes('Receiving end') || error.message.includes('message port') ?
      'Обновите исходную вкладку и снова откройте расширение.' : error.message;
  } finally { enable(true); }
}

copy.onclick = () => transfer('copy');
sendTask.onclick = () => transfer('send');
save.onclick = () => transfer('svg');
saveFig.onclick = () => transfer('fig');
identify().catch(() => { task.textContent = 'Не удалось определить открытую вкладку.'; });
