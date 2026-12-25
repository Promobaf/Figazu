const fluentTheme = {
  "colorNeutralForeground1": "#242424",
  "colorBrandForegroundLink": "#115ea3",
  "colorNeutralBackground1": "#ffffff",
  "spacingHorizontalXXXL": 32,
  "fontSizeHero700": 28,
  "lineHeightHero700": 36,
  "fontSizeBase500": 20,
  "lineHeightBase500": 28,
  "fontSizeBase400": 16,
  "lineHeightBase400": 22,
  "fontSizeBase300": 14,
  "lineHeightBase300": 20,
  "colorNeutralStroke1": "#d1d1d1",
  "spacingHorizontalM": 12,
  "spacingHorizontalS": 8,
  "colorBrandBackground2": "#ebf3fc",
  "borderRadiusXLarge": 8,
  "colorNeutralForeground2": "#424242",
  "spacingHorizontalL": 16
};
const collection = 'https://azure.da.lan/Datagile/';

function taskPageName(item) {
  return item.id + ' - ' + item.title.trim();
}

function authorLabel(author) {
  return author ? 'Автор — ' + author : '';
}

function workItemApiUrl(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Некорректный номер задачи.');
  return collection + '_apis/wit/workitems/' + id + '?fields=System.Title,System.Description,System.TeamProject,System.CreatedBy&api-version=5.0';
}

// Figma document thread. The UI handles Azure requests and HTML parsing.
const WIDTH = 1024;
let fontFamily = 'Segoe UI';
const font = style => ({ family: fontFamily, style: style === 'Semibold' && fontFamily === 'Inter' ? 'Semi Bold' : style });
let fontLoad;
function loadDocumentFonts() {
  if (!fontLoad) {
    const load = () => Promise.all(['Regular', 'Semibold', 'Bold', 'Italic', 'Bold Italic'].map(s => figma.loadFontAsync(font(s))));
    fontLoad = load().catch(() => { fontFamily = 'Inter'; return load(); }).catch(error => { fontLoad = null; throw error; });
  }
  return fontLoad;
}
function paint(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { type: 'SOLID', color: { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 } };
}
const ink = paint(fluentTheme.colorNeutralForeground1);
const blue = paint(fluentTheme.colorBrandForegroundLink);
const paper = paint(fluentTheme.colorNeutralBackground1);
const sheetInset = fluentTheme.spacingHorizontalXXXL;
const type = {
  title: [fluentTheme.fontSizeHero700, fluentTheme.lineHeightHero700, 'Semibold'],
  heading: [fluentTheme.fontSizeBase500, fluentTheme.lineHeightBase500, 'Semibold'],
  subheading: [fluentTheme.fontSizeBase400, fluentTheme.lineHeightBase400, 'Semibold'],
  body: [fluentTheme.fontSizeBase400, fluentTheme.lineHeightBase400, 'Regular'],
  meta: [fluentTheme.fontSizeBase300, fluentTheme.lineHeightBase300, 'Regular'],
  number: [fluentTheme.fontSizeBase300, fluentTheme.lineHeightBase300, 'Semibold']
};
const role = 'azureBoardsRole';

function column(node, width, padding, gap) {
  node.layoutMode = 'VERTICAL';
  node.resize(width, 100);
  node.counterAxisSizingMode = 'FIXED';
  node.primaryAxisSizingMode = 'AUTO';
  node.paddingLeft = node.paddingRight = padding;
  node.paddingTop = node.paddingBottom = padding;
  node.itemSpacing = gap;
  node.clipsContent = false;
}

function textBlock(parent, runs, typography, name) {
  const text = figma.createText();
  parent.appendChild(text);
  text.name = name;
  const [size, line, style] = typography;
  text.fontName = font(style);
  text.fontSize = size;
  text.lineHeight = { unit: 'PIXELS', value: line };
  text.fills = [ink];
  text.characters = runs.map(r => r.text).join('');
  text.layoutSizingHorizontal = 'FILL';
  text.textAutoResize = 'HEIGHT';
  let start = 0;
  for (const run of runs) {
    const end = start + run.text.length;
    if (end === start) continue;
    if (run.bold || run.italic) {
      const heavy = style !== 'Regular' || run.bold;
      text.setRangeFontName(start, end, font(run.italic ? (heavy ? 'Bold Italic' : 'Italic') : 'Bold'));
    }
    if (run.href) {
      text.setRangeHyperlink(start, end, { type: 'URL', value: run.href });
      text.setRangeTextDecoration(start, end, 'UNDERLINE');
      text.setRangeFills(start, end, [blue]);
    }
    start = end;
  }
  return text;
}

function imageFallback(body, block, item) {
  const hint = block.alt ? ' — ' + block.alt : '';
  textBlock(body, [{ text: block.url ? 'Открыть изображение' + hint : 'Изображение в исходной задаче' + hint,
    href: block.url || item.url }], type.meta, 'Ссылка на изображение');
}

function renderTable(parent, item, table, width) {
  const grid = figma.createFrame();
  parent.appendChild(grid);
  grid.name = 'Таблица';
  grid.layoutMode = 'GRID';
  grid.resize(width, 1);
  grid.gridAutoTracks = 'NONE';
  grid.gridRowCount = table.rows.length;
  grid.gridColumnCount = table.columns;
  for (const track of grid.gridRowSizes) track.type = 'HUG';
  grid.gridRowGap = grid.gridColumnGap = 0;
  grid.paddingLeft = grid.paddingRight = grid.paddingTop = grid.paddingBottom = 0;
  grid.layoutSizingHorizontal = 'FILL';
  grid.layoutSizingVertical = 'HUG';
  grid.fills = [paper];
  const border = paint(fluentTheme.colorNeutralStroke1);
  grid.strokes = [border];
  grid.strokeAlign = 'INSIDE';
  let missing = 0;
  for (const [rowIndex, row] of table.rows.entries()) {
    for (const cell of row) {
      const box = figma.createFrame();
      grid.appendChildAt(box, rowIndex, cell.column);
      box.name = (cell.header ? 'Заголовок ' : 'Ячейка ') + (rowIndex + 1) + ' · ' + (cell.column + 1);
      box.gridColumnSpan = cell.colSpan;
      box.gridRowSpan = cell.rowSpan;
      const cellWidth = Math.max(1, width * cell.colSpan / table.columns);
      const inset = Math.min(fluentTheme.spacingHorizontalM, Math.floor((cellWidth - 1) / 2));
      column(box, cellWidth, fluentTheme.spacingHorizontalS, fluentTheme.spacingHorizontalS);
      box.paddingLeft = box.paddingRight = inset;
      box.layoutSizingHorizontal = 'FILL';
      box.layoutSizingVertical = 'HUG';
      box.gridChildVerticalAlign = 'MIN';
      box.minHeight = type.body[1] + 2 * box.paddingTop;
      box.fills = [cell.header ? paint(fluentTheme.colorBrandBackground2) : paper];
      box.strokes = [border];
      box.strokeAlign = 'INSIDE';
      box.strokeTopWeight = rowIndex === 0 ? 0 : 1;
      box.strokeLeftWeight = cell.column === 0 ? 0 : 1;
      box.strokeBottomWeight = box.strokeRightWeight = 0;
      if (cell.blocks.length) missing += renderBlocks(box, item, cell.blocks, cellWidth - 2 * inset);
      else textBlock(box, [], type.body, 'Текст');
    }
  }
  // Use Figma's measured row edges so borders meet and edited text can still grow.
  const edges = new Map(grid.children.map(box => [box.gridRowAnchorIndex, box.y]));
  edges.set(table.rows.length, grid.height);
  for (const box of grid.children) {
    const bottom = edges.get(box.gridRowAnchorIndex + box.gridRowSpan);
    if (bottom !== undefined) box.minHeight = Math.max(box.minHeight, bottom - edges.get(box.gridRowAnchorIndex));
  }
  return missing;
}

async function render(sheet, item, blocks, width) {
  const header = figma.createFrame();
  sheet.appendChild(header);
  header.name = 'Задача Azure Boards';
  column(header, width, sheetInset, fluentTheme.spacingHorizontalM);
  header.layoutSizingHorizontal = 'FILL';
  header.fills = [paint(fluentTheme.colorBrandBackground2)];
  header.topLeftRadius = header.topRightRadius = fluentTheme.borderRadiusXLarge;
  const meta = figma.createFrame();
  header.appendChild(meta);
  meta.name = 'Источник';
  column(meta, width - 2 * sheetInset, 0, fluentTheme.spacingHorizontalS);
  if (width >= 420) meta.layoutMode = 'HORIZONTAL';
  meta.layoutSizingHorizontal = 'FILL';
  meta.layoutSizingVertical = 'HUG';
  meta.fills = [];
  textBlock(meta, [{ text: '#' + item.id }], type.number, 'Номер задачи').fills = [blue];
  const source = textBlock(meta, [{ text: 'Открыть в Azure DevOps', href: item.url }], type.meta, 'Исходная задача');
  if (meta.layoutMode === 'HORIZONTAL') source.textAlignHorizontal = 'RIGHT';
  const title = textBlock(header, [{ text: item.title }], type.title, 'Название задачи');
  if (item.author) {
    const author = textBlock(header, [{ text: authorLabel(item.author) }], type.meta, 'Автор задачи');
    author.fills = [paint(fluentTheme.colorNeutralForeground2)];
  }
  const body = figma.createFrame();
  sheet.appendChild(body);
  body.name = 'Текст и изображения';
  column(body, width, sheetInset, fluentTheme.spacingHorizontalL);
  body.layoutSizingHorizontal = 'FILL';
  body.fills = [];
  if (!blocks.length) textBlock(body, [{ text: 'Описание задачи пусто.' }], type.body, 'Описание');
  return { title, missing: renderBlocks(body, item, blocks, width - 2 * sheetInset) };
}

function renderBlocks(body, item, blocks, width) {
  let missing = 0;
  for (const block of blocks) {
    if (block.kind === 'table') {
      missing += renderTable(body, item, block, width);
    } else if (block.kind === 'image') {
      let hash;
      if (block.bytes) {
        try { hash = figma.createImage(new Uint8Array(block.bytes)).hash; } catch (_) { /* Keep a source link below. */ }
      }
      if (!hash) {
        imageFallback(body, block, item);
        missing++;
        continue;
      }
      const rect = figma.createRectangle();
      body.appendChild(rect);
      rect.name = block.alt || 'Скриншот';
      const w = Math.min(width, block.width);
      rect.resize(w, Math.max(1, w * block.height / block.width));
      rect.fills = [{ type: 'IMAGE', scaleMode: 'FIT', imageHash: hash }];
      if (block.href) textBlock(body, [{ text: 'Перейти по ссылке изображения', href: block.href }], type.meta, 'Ссылка');
    } else {
      const heading = block.kind === 'heading';
      textBlock(body, block.runs, heading ? (block.level < 3 ? type.heading : type.subheading) : type.body,
        heading ? 'Заголовок' : 'Текст');
    }
  }
  return missing;
}

const pageKeyFor = key => 'azurePage-' + encodeURIComponent(key);
const pageNumbers = page => (page.name.match(/\d+/g) || []).map(Number);

function matchingPages(id) {
  const choices = [];
  figma.root.children.forEach((page, index) => {
    if (pageNumbers(page).includes(id)) choices.push({ id: page.id, name: page.name, position: index + 1 });
  });
  return choices;
}

async function importTask(item, blocks, ruleVersion, destination) {
  const automatic = ruleVersion !== undefined;
  const pageKey = pageKeyFor(item.key);
  const skip = () => automatic && (ruleVersion !== activeRuleVersion || !!figma.root.getPluginData(pageKey));
  if (skip()) return { skipped: true };
  const pageId = figma.root.getPluginData(pageKey);
  let page = figma.root.children.find(p => p.id === pageId);
  const linked = !!page;
  if (linked && destination && destination !== page.id) throw new Error('Задача уже привязана к другой странице. Повторите импорт.');
  if (!linked && destination !== 'new') {
    const choices = matchingPages(item.id);
    if (!destination && choices.length) return { choices };
    if (destination) {
      page = figma.root.children.find(p => p.id === destination && pageNumbers(p).includes(item.id));
      if (!page) throw new Error('Выбранная страница удалена или переименована. Повторите импорт.');
    }
  }
  await loadDocumentFonts();
  if (page) await page.loadAsync();
  const originalPage = figma.currentPage;
  const newPage = !page;
  // An adopted page keeps its name and can contain descriptions for several tasks.
  const adopted = !!page && (!linked || !!page.getPluginData(pageKey));
  const frameKey = adopted ? pageKey : 'azureFrameId';
  let frame;
  if (linked) {
    const frameId = page.getPluginData(frameKey);
    frame = frameId ? await figma.getNodeByIdAsync(frameId) : null;
    let ancestor = frame;
    while (ancestor && ancestor.type !== 'PAGE') ancestor = ancestor.parent;
    if (ancestor !== page || !frame || frame.type !== 'FRAME' || frame.getPluginData(role) !== 'frame') frame = null;
  }
  const newFrame = !frame;
  const width = frame ? Math.max(120, frame.width) : WIDTH;
  const body = figma.createFrame();
  let rendered;
  let oldName;
  try {
    body.visible = false;
    body.name = 'Содержимое задачи';
    body.setPluginData(role, 'content');
    column(body, width, 0, 0);
    body.fills = [paper];
    body.cornerRadius = fluentTheme.borderRadiusXLarge;
    rendered = await render(body, item, blocks, width);
    if (skip()) {
      body.remove();
      return { skipped: true };
    }
    if (!page && !destination) {
      const choices = matchingPages(item.id);
      if (choices.length) {
        body.remove();
        return { choices };
      }
    }
    if (destination && destination !== 'new' && (page.removed || !linked && !pageNumbers(page).includes(item.id))) {
      throw new Error('Выбранная страница удалена или переименована. Повторите импорт.');
    }
    if (!page) page = figma.createPage();
    oldName = page.name;
    if (!frame) {
      const right = page.children.reduce((max, n) => n === body ? max : Math.max(max, n.x + n.width + 80), 0);
      frame = figma.createFrame();
      page.appendChild(frame);
      frame.layoutMode = 'HORIZONTAL';
      frame.resize(width, 100);
      frame.primaryAxisSizingMode = 'FIXED';
      frame.counterAxisSizingMode = 'AUTO';
      frame.paddingLeft = frame.paddingRight = frame.paddingTop = frame.paddingBottom = 0;
      frame.itemSpacing = 0;
      frame.clipsContent = false;
      frame.fills = [];
      frame.x = right;
      frame.y = 0;
      frame.name = 'Описание задачи';
      frame.setPluginData(role, 'frame');
    }
    const previous = frame.children.find(child => child.getPluginData(role) === 'content');
    if (!automatic) await figma.setCurrentPageAsync(page);
    frame.insertChild(previous ? frame.children.indexOf(previous) : 0, body);
    if (frame.layoutMode !== 'NONE') body.layoutSizingHorizontal = 'FILL';
    body.visible = true;
    if (!adopted) page.name = taskPageName(item);
    page.setPluginData(frameKey, frame.id);
    figma.root.setPluginData(pageKey, page.id);
    if (previous) previous.remove();
  } catch (error) {
    if (!body.removed) body.remove();
    if (newFrame && frame && !frame.removed) frame.remove();
    if (!automatic && figma.currentPage !== originalPage) await figma.setCurrentPageAsync(originalPage);
    if (newPage && page && !page.removed) page.remove();
    else if (page && !page.removed && oldName !== undefined) page.name = oldName;
    throw error;
  }
  if (!automatic) {
    page.selection = [frame];
    figma.viewport.scrollAndZoomIntoView([frame.height > 1400 ? rendered.title : frame]);
    if (figma.viewport.zoom > 1) figma.viewport.zoom = 1;
  }
  return { updated: !newFrame, adopted, pageName: page.name, missing: rendered.missing };
}

// Conditions stay on this client. Copies inherit the initial selection, then track their own changes.
let profileSlot = '', definitionKey = '', currentRule = null;
const newKey = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
async function loadRule() {
  const profile = await figma.clientStorage.getAsync('azureRuleProfile');
  profileSlot = profile ? 'azureRuleSlot-' + profile : '';
  const raw = profileSlot && figma.root.getPluginData(profileSlot);
  if (raw) {
    const state = JSON.parse(raw);
    const definition = await figma.clientStorage.getAsync(state.key);
    if (!definition) return null;
    definitionKey = state.key;
    currentRule = Object.assign({}, definition, { enabled: state.enabled, lastPage: state.lastPage,
      ignoredIds: (definition.ignoredIds || []).filter(id => !figma.root.getPluginData(definitionKey + '-released-' + id)) });
  } else {
    const legacy = figma.root.getPluginData('azureRuleFile');
    currentRule = legacy ? await figma.clientStorage.getAsync('azureRule-' + legacy) : null;
  }
  return currentRule;
}

function storeFileState(key, rule) {
  figma.root.setPluginData(profileSlot, JSON.stringify({ key, enabled: rule.enabled, lastPage: rule.lastPage }));
}

async function storeRule(rule) {
  if (!profileSlot) {
    const profile = await figma.clientStorage.getAsync('azureRuleProfile') || newKey();
    await figma.clientStorage.setAsync('azureRuleProfile', profile);
    profileSlot = 'azureRuleSlot-' + profile;
  }
  let key = definitionKey;
  if (rule.enabled || !key) {
    key = 'azureRuleDef-' + newKey();
    await figma.clientStorage.setAsync(key, rule);
  }
  storeFileState(key, rule);
  definitionKey = key;
  currentRule = rule;
}

let activeRuleVersion = 0;
let documentWrites = Promise.resolve();
function enqueueImport(msg) {
  const job = documentWrites.then(() => importTask(msg.item, msg.blocks, msg.ruleVersion, msg.destination));
  documentWrites = job.catch(() => {});
  return job;
}

function pageLimitError(error) {
  return /page limit|only comes with|upgrade.*pages/i.test(String(error.message || error));
}

function importError(error) {
  return pageLimitError(error)
    ? 'Достигнут лимит страниц Figma. Освободите страницу или выберите другой файл.' : 'Ошибка импорта в Figma. ' + String(error.message || error);
}

let ruleWrites = Promise.resolve();
function saveRuleState(msg) {
  const write = ruleWrites.then(async () => {
    if (msg.type === 'set-rule') {
      await storeRule(msg.rule);
      return { version: ++activeRuleVersion };
    }
    if (activeRuleVersion !== msg.ruleVersion || !currentRule || !currentRule.enabled) return;
    const updated = Object.assign({}, currentRule, msg.progress);
    if (!definitionKey) return storeRule(updated);
    if (msg.progress.ignoredIds) {
      const remaining = new Set(msg.progress.ignoredIds);
      for (const id of currentRule.ignoredIds || []) {
        if (!remaining.has(id)) figma.root.setPluginData(definitionKey + '-released-' + id, '1');
      }
    }
    if (msg.progress.lastPage) storeFileState(definitionKey, updated);
    currentRule = updated;
  });
  ruleWrites = write.catch(() => {});
  return write;
}

figma.showUI(__html__, { width: 400, height: 266, themeColors: true });
figma.ui.onmessage = async msg => {
  if (msg.type === 'resize') {
    if (Number.isFinite(msg.height)) figma.ui.resize(400, Math.min(620, Math.max(160, Math.ceil(msg.height))));
  } else if (msg.requestId || msg.type === 'import') {
    const reply = { type: 'rule-reply', requestId: msg.requestId };
    try {
      if (msg.type === 'open-task-json') {
        figma.openExternal(workItemApiUrl(msg.id));
      } else if (msg.type === 'get-rule') {
        reply.value = { rule: await loadRule(), version: activeRuleVersion };
      } else if (msg.type === 'set-rule' || msg.type === 'rule-progress') {
        reply.value = await saveRuleState(msg);
      } else if (msg.type === 'task-statuses') {
        const numbers = new Set();
        const pages = figma.root.children;
        const liveIds = new Set(pages.map(page => page.id));
        for (const page of pages) for (const id of pageNumbers(page)) numbers.add(id);
        reply.value = msg.tasks.map(task => {
          const linkedId = figma.root.getPluginData(pageKeyFor(task.key));
          if (numbers.has(task.id) && !liveIds.has(linkedId)) return 'choose';
          return linkedId ? 'imported' : 'new';
        });
      } else if (msg.type === 'open-result') {
        const id = figma.root.getPluginData(pageKeyFor(msg.key));
        const page = figma.root.children.find(p => p.id === id);
        if (!page) throw new Error('Страница уже удалена из этого файла.');
        await figma.setCurrentPageAsync(page);
      } else if (msg.type === 'import' || msg.type === 'auto-import') {
        reply.value = await enqueueImport(msg);
        if (msg.type === 'import' && !reply.value.choices) {
          const result = reply.value;
          const summary = result.adopted ? (result.updated ? 'Обновлено' : 'Добавлено') + ' описание #' + msg.item.id +
            ' на странице «' + result.pageName + '»' : (result.updated ? 'Обновлена страница #' : 'Создана страница #') + msg.item.id;
          result.message = summary + (result.missing ? '. Изображений заменено ссылками: ' + result.missing : '');
          figma.notify(result.message);
        }
      }
    } catch (error) {
      const message = String(error.message || error);
      reply.error = msg.type === 'auto-import' || msg.type === 'import' ? importError(error) :
        msg.type === 'open-result' || msg.type === 'open-task-json' ? message : 'Не удалось прочитать или сохранить настройки Figma. ' + message;
      if (msg.type === 'auto-import' && pageLimitError(error)) reply.code = 'PAGE_LIMIT';
    }
    figma.ui.postMessage(reply);
  }
};
