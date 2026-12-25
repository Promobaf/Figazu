# Сборка Figazu

Браузерные расширения и плагин Figma Desktop работают независимо. Для установки готовых версий откройте [инструкции](../README.md#установка).

## Выпуск с иллюстрациями

Понадобятся Node.js 24, npm 11, Chrome и подписанный Mozilla файл `dist/Figazu-Firefox.xpi` той же версии. После установки зависимостей выполните полную сборку из корня проекта.

```sh
npm ci
npm install --no-save --package-lock=false playwright
npm run build:release
npm run test:packages
```

Файлы для GitHub находятся в `dist/release-<версия>/`. Каждый ZIP включает одностраничный PDF и автономную HTML-инструкцию. Общий PDF содержит четыре страницы. В `SHA256SUMS.txt` записаны контрольные суммы установщиков и общего руководства.

Для правки инструкций меняйте `extension/tools/guide.mjs` и `guide.css`. Команда `npm run build:guides` обновляет картинки в `docs/install/`, файлы PDF и HTML. Она не требует XPI. Для проверки исходной подписанной сборки сохранена копия `extension/tools/amo-1.4.1.html`. Новое руководство Firefox лежит в ZIP рядом с неизменённым XPI.

## Расширения

Запускайте команды из корня проекта в Node.js 24 с npm 11. В папке `extension/vendor` уже есть собранные библиотеки и шрифты. Для обычной сборки браузерных пакетов достаточно двух команд.

```sh
npm run build:browsers
npm run test:packages
```

В `dist/` появятся отдельные каталоги и ZIP для Chrome, Firefox и Safari, инструкция `Figazu-Install.html` и комплект разработчика `Figazu-Signing.zip`. Обычная сборка создаёт неподписанные пакеты. Для постоянной установки Firefox скачайте подписанный XPI из [выпусков](https://github.com/Promobaf/Figazu/releases).

Если менялись зависимости экспорта в Figma, сначала пересоберите `extension/vendor/figma.js`.

```sh
npm ci --prefix extension/tools --include=dev
npm run build --prefix extension/tools
```

### Подпись Firefox и Safari

Откройте `dist/Figazu-Signing/Release.html` после сборки. Там приведены шаги для выпуска обоих расширений.

* **Firefox.** Для новой версии используйте существующую карточку Figazu в Центре разработчика Mozilla, канал самостоятельного распространения и прежний ID `figazu@figazu.local`. Загрузите ZIP расширения и архив исходников из `dist/Figazu-Signing/Firefox/`. Версия в `extension/manifest.json` должна быть выше предыдущей. Сохраните одобренный XPI без изменений как `dist/Figazu-Firefox.xpi`.
* **Safari.** Для постоянной версии нужен Mac с Xcode и доступом к команде Apple Developer Program. Скрипты в `dist/Figazu-Signing/Safari/` помогают создать проект и проверить подписанное приложение после экспорта из Xcode.

Для проверки подписанного XPI укажите пути к Firefox и geckodriver. Тест использует отдельный профиль в `.local/qa/firefox-persistence/`, устанавливает расширение один раз и запускает браузер дважды.

```sh
node extension/tests/firefox-restart.mjs /path/to/firefox /path/to/geckodriver dist/Figazu-Firefox.xpi
node extension/tools/package-firefox.mjs
```

Вторая команда сверяет пакет с отправленными файлами и упаковывает неизменённый XPI вместе с инструкцией. Подпись проверяет сам Firefox во время установки.

## Плагин Figma Desktop

```sh
npm ci
npm run build
```

Исходники лежат в `source/`. Команда обновляет `code.js`, `ui.html` и `bookmark.html` в корне. Для локального запуска импортируйте корневой `manifest.json` через меню Development в Figma Desktop. Для распространения упакуйте эти четыре файла, `THIRD-PARTY-NOTICES.txt` и инструкцию `docs/figma.md` под именем `README.md` в корень ZIP.

## Проверки переноса

Для проверок с тестовыми данными нужны Chrome и пакет Playwright. Установите зависимости в локальную копию проекта и запустите тесты последовательно.

```sh
npm install --no-save --package-lock=false playwright
node --test --test-concurrency=1 tests/*.cjs extension/tests/confluence.cjs extension/tests/transfer.cjs extension/tests/send.cjs
```

Для дополнительных проверок движков Firefox и WebKit соберите расширения и выполните следующие команды.

```sh
npx playwright install firefox webkit
node --test extension/tests/browsers.cjs
```

Эти проверки подставляют тестовые ответы Azure Boards и Confluence. Они проверяют перенос содержимого и не требуют входа в рабочие аккаунты. Проверка на WebKit не заменяет установку расширения в Safari на Mac.
