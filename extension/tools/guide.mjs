import { readFile } from 'node:fs/promises';

const load = name => readFile(new URL(name, import.meta.url));
const css = (await load('guide.css')).toString('utf8');
const logo = '<img class="logo" alt="" src="data:image/png;base64,' + (await load('../icon48.png')).toString('base64') + '">';
const { version } = JSON.parse(await load('../manifest.json'));
const svg = content => '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' + content + '</svg>';
const folder = svg('<path fill="#edac2c" d="M1 4h9l3 3h10v13H1z"/><path fill="#ffd46a" d="M1 9h22v11H1z"/>');
const doc = svg('<path fill="#fff" stroke="#71839c" stroke-width="1.5" d="M5 2h9l5 5v15H5z"/><path d="M14 2v6h5M8 12h8M8 16h6" stroke="#657994" stroke-width="1.5"/>');
const gear = svg('<circle cx="12" cy="12" r="7" stroke="#34415b" stroke-width="4"/><circle cx="12" cy="12" r="10" stroke="#34415b" stroke-width="3" stroke-dasharray="4.3 3.55"/>');
const dots = '<i class="dots"></i>';
const toggle = '<span class="pill"></span>';
const check = '<span class="tick">✓</span>';
const file = (icon, name, on=false) => '<div class="file' + (on ? ' u' : '') + '">' + icon + name + '</div>';
const button = name => '<span class="btn u">' + name + '</span>';
const row = (a,b) => '<div class="row"><b>' + a + '</b><div class="right">' + b + '</div></div>';
const browser = url => dots + '<span class="addr">' + url + '</span>';
const panel = (bar, body, variant='') => '<div class="panel ' + variant + '">' +
  (bar ? '<div class="bar">' + bar + '</div>' : '') + '<div class="pad">' + body + '</div></div>';
const mac = (bar, body) => panel(dots + bar, body, 'mac');
const select = (a,b) => '<div class="switch"><span>' + a + '</span><span class="selected">' + b + '</span></div>';
const actions = name => '<div class="row end gap"><span class="btn">Отмена</span>' + button(name) + '</div>';
const pages = {
  Chrome: {
    title: 'Chrome', sub: 'Google Chrome на компьютере',
    lead: 'Скачайте <code>Figazu-Chrome.zip</code>. Оставьте распакованную папку на компьютере. Chrome загружает расширение из неё при каждом запуске.',
    steps: [
      ['Распакуйте архив', 'В Windows щёлкните правой кнопкой по ZIP и выберите <strong>Извлечь всё…</strong>. На Mac дважды нажмите на архив. Переместите папку в удобное место, например в «Документы».',
        'Папка Figazu-Chrome с файлом manifest.json внутри',
        panel(dots + 'Документы',file(folder,'Figazu-Chrome',true) + '<div style="padding-left:22px">' + file(doc,'manifest.json') + file(doc,'popup.html') + '</div>')],
      ['Включите режим разработчика', 'Введите <code>chrome://extensions</code> в адресную строку и нажмите <strong>Enter</strong>. Вверху справа включите переключатель <strong>Режим разработчика</strong>.',
        'На странице расширений включён режим разработчика',
        panel(browser('chrome://extensions'),'<b>Расширения</b><div class="item u gap" style="padding-right:26px">Режим разработчика<span class="right">' + toggle + '</span></div>')],
      ['Загрузите папку', 'Нажмите <strong>Загрузить распакованное расширение</strong>. Выберите папку, в которой сразу виден <code>manifest.json</code>. Подтвердите выбор папки.',
        'Кнопка загрузки распакованного расширения и включённая карточка Figazu',
        panel(dots+'Расширения','<div class="item u" style="font-size:.93em">Загрузить распакованное расширение</div><div class="file gap">'+logo+'<b>Figazu</b><span class="right">'+toggle+'</span></div>')]
    ],
    done: 'Проверьте расширение', tip: 'Обновите вкладку с задачей или страницей Confluence. Нажмите значок пазла справа от адресной строки. Закрепите <strong>Figazu</strong> кнопкой с булавкой и откройте его с панели Chrome.'
  },
  Firefox: {
    title: 'Firefox', sub: 'Firefox 142+ на компьютере',
    lead: 'Распакуйте ZIP и найдите <code>Figazu-Firefox.xpi</code>. Файл XPI уже подписан Mozilla. Если скачали его отдельно, сразу переходите к первому шагу.',
    steps: [
      ['Откройте дополнения', 'Если раньше ставили временную версию, перезапустите Firefox. В адресной строке введите <code>about:addons</code> и нажмите <strong>Enter</strong>. Слева выберите <strong>Расширения</strong>.',
        'В адресной строке about:addons, слева выбраны расширения',
        panel(browser('about:addons'),'<div style="width:67%"><div class="item u">Расширения</div><div class="item">Темы</div></div>')],
      ['Выберите установку из файла', 'Нажмите <strong>шестерёнку</strong> рядом с заголовком списка расширений. Выберите <strong>Установить дополнение из файла…</strong>.',
        'Раскрыто меню шестерёнки с установкой дополнения из файла',
        panel('',row('Управление расширениями','<span class="gear">'+gear+'⌄</span>')+'<div class="item gap subtle">Проверить наличие обновлений</div><div class="item u">Установить дополнение из файла…</div>')],
      ['Добавьте Figazu', 'Выберите <code>Figazu-Firefox.xpi</code> и нажмите <strong>Открыть</strong>. Проверьте имя и разрешения, затем нажмите <strong>Добавить</strong>. Если Firefox уже показал это окно при скачивании, достаточно подтвердить установку.',
        'Подтверждение установки Figazu с кнопкой Добавить',
        panel('', '<div class="row">'+logo+'<b>Добавить Figazu?</b></div><div class="gap subtle">Запрашиваемые разрешения</div>'+actions('Добавить'))]
    ],
    done: 'Проверьте после перезапуска', tip: 'Полностью закройте Firefox и снова откройте его в том же профиле. На странице <code>about:addons</code> Figazu должен быть включён. Загрузка через <code>about:debugging</code> действует только до перезапуска.'
  },
  Safari: {
    title: 'Safari', sub: 'Safari 18.4+ на Mac',
    lead: '<strong>Временная установка.</strong> Сохраните <code>Figazu-Safari.zip</code> или распакованную папку. Расширение работает до выхода из Safari, но не дольше 24 часов.',
    steps: [
      ['Покажите вкладку разработчика', 'Откройте <strong>Safari → Настройки → Дополнения</strong> (Advanced). Внизу включите <strong>Показывать функции для веб-разработчиков</strong>. Если вкладка «Разработчик» уже есть, перейдите к шагу 2.',
        'Раздел Advanced и флажок для включения функций веб-разработчика',
        mac('Safari',select('Расширения','Дополнения')+'<div class="item u gap">'+check+'<span>Показывать функции для<br>веб-разработчиков</span></div>')],
      ['Добавьте расширение', 'На вкладке <strong>Разработчик</strong> (Developer) нажмите <strong>Добавить временное расширение…</strong>. При запросе подтвердите действие в macOS. Выберите ZIP или папку с <code>manifest.json</code>.',
        'В настройках Developer выделена команда Add Temporary Extension',
        mac('Safari',select('Дополнения','Разработчик')+'<div class="item u gap">Добавить временное расширение…</div>')],
      ['Включите Figazu', 'На вкладке <strong>Расширения</strong> откройте список временных расширений. Поставьте флажок рядом с <strong>Figazu</strong> и подтвердите включение, если Safari попросит.',
        'В разделе временных расширений установлен флажок Figazu',
        mac('Расширения','<div class="subtle">Временные расширения</div><div class="file u gap">'+check+logo+'Figazu</div>')]
    ],
    done: 'Разрешите доступ к странице', tip: 'Откройте задачу или страницу Confluence, нажмите значок Figazu на панели Safari и разрешите доступ к этому сайту. Когда срок установки закончится, повторите шаги 2 и 3.'
  },
  Figma: {
    title: 'Figma Desktop', sub: 'Плагин для Azure Boards',
    lead: 'Скачайте <code>Figazu-Figma.zip</code> и распакуйте в постоянную папку. Откройте файл Figma Design с правом редактирования в приложении Figma на компьютере.',
    steps: [
      ['Откройте меню плагинов', 'Щёлкните правой кнопкой по пустому месту на холсте. В меню <strong>Plugins</strong> откройте <strong>Development</strong> и выберите <strong>Import plugin from manifest…</strong>.',
        'В меню Plugins выбрана команда Development, Import plugin from manifest',
        '<div class="panel dark"><div class="item">Plugins <span>›</span></div><div class="item">Development <span>›</span></div><div class="item u">Import plugin from manifest…</div></div>'],
      ['Укажите manifest.json', 'В распакованной папке <strong>Figazu-Figma</strong> выберите файл <code>manifest.json</code> и нажмите <strong>Открыть</strong>. Файл должен лежать рядом с <code>code.js</code> и <code>ui.html</code>.',
        'В папке плагина выбран файл manifest.json',
        panel(dots+'Figazu-Figma',file(doc,'code.js')+file(doc,'manifest.json',true)+file(doc,'ui.html'))],
      ['Запустите плагин', 'Снова откройте меню <strong>Plugins → Development</strong> и выберите <strong>Figazu</strong>. Вставьте номер или ссылку на задачу Azure Boards и нажмите <strong>Импортировать задачу</strong>.',
        'В окне Figazu введён номер задачи и выделена кнопка импорта',
        panel(logo+'Figazu','<div class="item" style="border:1px solid #becad6">1012259</div><div class="gap">'+button('Импортировать задачу')+'</div>')]
    ],
    done: 'Проверьте результат', tip: 'В файле появится страница с описанием задачи. Если страница с таким номером уже есть, выберите её или создайте новую. Оставьте папку плагина на месте, чтобы Figma могла открыть его снова.'
  }
};

export const platforms = Object.keys(pages);
export function guide(platform='Chrome') {
  if (!pages[platform]) throw Error('Unknown platform ' + platform);
  const title = 'Figazu · Установка · ' + pages[platform].title;
  const inputs = platforms.map(id => '<input type="radio" name="platform" id="'+id+'"'+(id===platform?' checked':'')+'>').join('');
  const tabs = platforms.map(id => '<label for="'+id+'">'+pages[id].title+'</label>').join('');
  const rules = platforms.map(id =>
    '#'+id+':checked ~ main .'+id.toLowerCase()+'{display:flex}'+
    '#'+id+':checked ~ .tabs [for='+id+']{background:#095ea4;color:white}'+
    '#'+id+':focus-visible ~ .tabs [for='+id+']{outline:2px solid #153654;outline-offset:3px}').join('\n');
  const sheets = platforms.map(id => {
    const {title, sub, lead, steps, done, tip} = pages[id];
    const rows = steps.map(([name, text, alt, picture]) =>
      '<li><div><h2>'+name+'</h2><p>'+text+'</p></div><figure role="img" aria-label="'+alt+'">'+picture+'</figure></li>').join('\n');
    return '<article class="'+id.toLowerCase()+'"><header>'+logo+'Figazu<small>'+sub+'</small></header>'+
      '<h1>Установка в '+title+'</h1><p class="lead">'+lead+'</p><ol>'+rows+'</ol>'+
      '<aside><b>'+done+'</b>'+tip+'</aside><footer><span>Figazu '+version+' · Схемы интерфейса</span>'+
      '<a href="https://github.com/Promobaf/Figazu/releases/tag/v'+version+'">Файлы на GitHub ↗</a></footer></article>';
  });
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+title+'</title><style>'+css+rules+'</style></head><body>'+inputs+
    '<nav class="tabs" aria-label="Выберите программу">'+tabs+'</nav><main>'+sheets.join('\n')+'</main>'+
    '<div class="help"><details><summary>Как вставить задачу или страницу из браузера</summary>'+
    '<p>Откройте задачу Azure Boards в коллекции Datagile или страницу Confluence. Для копирования части страницы выделите нужный фрагмент. Нажмите значок Figazu, затем <strong>Скопировать для Figma</strong>. Не закрывайте окно, пока не появится сообщение «Скопировано».</p>'+
    '<p>Нажмите на свободное место на холсте Figma Design и вставьте фрейм с помощью <kbd>Ctrl+V</kbd> или <kbd>⌘V</kbd>. Если вставка не сработала, нажмите <strong>Скачать .fig со ссылками</strong> и выберите <strong>Import</strong> в списке файлов Figma.</p>'+
    '<p>Чтобы создать страницу, откройте файл Figma Design в том же браузере, разрешите доступ к www.figma.com и разверните список Pages. На исходной вкладке нажмите <strong>Отправить в Figma…</strong>, выберите файл и нажмите <strong>Создать страницу в файле</strong>.</p></details>'+
    '<details><summary>Как обновить Figazu</summary><p><strong>Chrome.</strong> Замените файлы в папке расширения и нажмите перезагрузку на карточке Figazu в <code>chrome://extensions</code>.</p>'+
    '<p><strong>Firefox.</strong> Установите новый подписанный XPI поверх текущей версии.</p><p><strong>Safari.</strong> Удалите прежнюю временную копию и выберите новый ZIP или папку.</p>'+
    '<p><strong>Figma Desktop.</strong> Закройте плагин и замените файлы в его папке. Запустите Figazu снова через Development.</p></details>'+
    '<p>На иллюстрациях показаны нужные элементы меню. Вид и названия команд зависят от версии программы и языка интерфейса.</p></div></body></html>';
}
