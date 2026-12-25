---
name: Figazu
description: Компактный плагин Fluent 2 для переноса задач Azure Boards в Figma.
colors:
  colorBrandBackground: "#0f6cbd"
  colorBrandBackground2: "#ebf3fc"
  colorBrandForegroundLink: "#115ea3"
  colorNeutralForegroundOnBrand: "#ffffff"
  colorNeutralBackground1: "#ffffff"
  colorNeutralBackground2: "#fafafa"
  colorNeutralForeground1: "#242424"
  colorNeutralForeground3: "#616161"
  colorNeutralStroke1: "#d1d1d1"
  colorNeutralStroke2: "#e0e0e0"
typography:
  caption1:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: "12px"
    lineHeight: "16px"
    fontWeight: 400
  body1:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: "14px"
    lineHeight: "20px"
    fontWeight: 400
rounded:
  borderRadiusSmall: "2px"
  borderRadiusMedium: "4px"
  borderRadiusXLarge: "8px"
spacing:
  spacingHorizontalS: "8px"
  spacingHorizontalM: "12px"
  spacingHorizontalL: "16px"
  spacingHorizontalXXXL: "32px"
components:
  button-primary:
    backgroundColor: "{colors.colorBrandBackground}"
    textColor: "{colors.colorNeutralForegroundOnBrand}"
    rounded: "{rounded.borderRadiusMedium}"
    padding: "7px 14px"
  button-secondary:
    backgroundColor: "{colors.colorNeutralBackground1}"
    textColor: "{colors.colorNeutralForeground1}"
    rounded: "{rounded.borderRadiusMedium}"
    padding: "7px 14px"
  input:
    backgroundColor: "{colors.colorNeutralBackground1}"
    rounded: "{rounded.borderRadiusMedium}"
    padding: "6px 10px"
  status:
    backgroundColor: "{colors.colorNeutralBackground2}"
    rounded: "{rounded.borderRadiusMedium}"
    padding: "10px 12px"
---

# Figazu

## Overview

В режиме «Импорт задачи» пользователь переносит одну задачу по номеру, ссылке или файлу. В «Автосоздании» он проверяет совпадения, затем включает правило. В обоих режимах синяя кнопка обозначает следующее основное действие.

## Colors

Источник значений — `@fluentui/tokens`. Сборка подставляет в интерфейс `webLightTheme` или `webDarkTheme` согласно теме Figma. Вне Figma используется системная тема. В таблице токенов выше приведены светлые значения. Для документа на холсте сборка всегда берёт `webLightTheme`.

Фон формы и основной текст образуют пару `colorNeutralBackground1` и `colorNeutralForeground1`. Шапка плагина использует `colorNeutralBackground2`, шапка задачи на холсте — `colorBrandBackground2`. Сообщения об успехе используют семейство `colorStatusSuccess`, сообщения об ошибке — `colorStatusDanger`. Результат описывается словами.

## Typography

В интерфейсе действует стек `fontFamilyBase` с Segoe UI. Основной текст имеет размер 14/20 px, подсказки и адрес коллекции — 12/16 px, заголовок плагина — 20/28 px. Подписи полей и кнопки имеют насыщенность 600.

Для текста на холсте плагин загружает Segoe UI и при недоступности переходит на Inter. Название задачи набрано полужирным начертанием 28/36 px, заголовки описания — 20/28 или 16/22 px, абзацы — 16/22 px. Ссылки в тексте подчёркнуты.

## Layout

Окно плагина имеет ширину 400 px. Высота подстраивается под содержимое в пределах 160–620 px. У формы боковые поля 24 px. Проект и исполнитель занимают отдельные строки, тип и статус задачи делят строку поровну с промежутком 12 px.

На холсте задача занимает горизонтальный фрейм Auto Layout начальной шириной 1024 px. Высота зависит от содержимого. Шапка располагается над описанием, у обоих блоков отступы 32 px. При ширине фрейма меньше 420 px номер задачи и ссылка на источник располагаются друг под другом. Таблицы используют Grid Auto Layout с равными по ширине столбцами, тонкими границами и светло-голубым фоном заголовков. Изображения вписываются в ширину описания или ячейки с сохранением пропорций.

## Elevation & Depth

Шапку и навигацию выделяет общий фон, группы и строки списка разделяет линия толщиной 1 px. У поля в фокусе внутренний штрих усиливает нижнюю границу.

## Shapes

У кнопок, полей и сообщений радиус `borderRadiusMedium`. Знак Boards и лист задачи используют `borderRadiusXLarge`. Выбранный режим отмечен полосой высотой 3 px с радиусом `borderRadiusSmall`.

## Components

- **Переключатель режимов.** Состояние выбранной кнопки передаётся через `aria-pressed`, полужирный текст и полосу под названием.
- **Поля и кнопки.** Поле имеет видимую подпись, минимальную высоту 36 px и усиленную нижнюю границу. При фокусе она принимает цвет `colorCompoundBrandStroke`. Кнопки и раскрывающиеся инструкции получают внешнюю рамку фокуса толщиной 2 px.
- **Проверка правила.** После проверки появляются условия, примеры совпадений и флажок для создания страниц по текущим совпадениям. Включение правила требует отдельного действия.
- **Сообщение о результате.** Текст в области `role="status"` сообщает ход операции, успех или причину ошибки. В режиме наблюдения ссылка открывает последнюю созданную страницу.
