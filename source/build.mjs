import { readFile, writeFile } from 'node:fs/promises';
import { webLightTheme, webDarkTheme } from '@fluentui/tokens';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const write = (name, value) => writeFile(new URL('../' + name, import.meta.url), value);
const styles = await read('fluent.css');
const cssTokens = [...new Set(Array.from(styles.matchAll(/var\(--(\w+)\)/g), match => match[1]))];
function themeVars(theme) {
  return cssTokens.map(key => {
    if (!(key in theme)) throw new Error('Unknown Fluent token: ' + key);
    return '  --' + key + ': ' + theme[key] + ';';
  }).join('\n');
}
const dark = themeVars(webDarkTheme);
const css = ':root {\n' + themeVars(webLightTheme) + '\n}\n' +
  ':root.figma-dark {\n' + dark + '\n}\n@media (prefers-color-scheme: dark) { :root:not(.figma-light) {\n' + dark + '\n} }\n' + styles;
const mark = (await read('board.svg')).replace('fill="#212121"', 'fill="currentColor"');
const workItemUrl = await read('workitem-url.js');
const client = workItemUrl + '\n' + await read('azure.js');
const script = '(async () => {\n' + client + '\n' + await read('export.js') + '\nawait exportOpenTask();\n})()';
const bookmark = 'javascript:void(' + encodeURIComponent(script).replaceAll("'", '%27') + ')';
const rules = await read('rules.js');
await write('ui.html', (await read('ui.html')).replace('/* FLUENT_STYLE */', () => css).replace('<!-- BOARD_ICON -->', () => mark)
  .replace('/* AZURE_CLIENT */', () => client).replace('/* PAGE_RULES */', () => rules));
await write('bookmark.html', (await read('bookmark.html')).replace('/* FLUENT_STYLE */', () => css).replace('BOOKMARK_URL', () => bookmark));

// The document sandbox has no CSS engine. Embed the same light-theme values it uses as native Figma paints and sizes.
const documentSource = await read('document.js');
const docTokens = {};
for (const [, key] of documentSource.matchAll(/fluentTheme\.(\w+)/g)) {
  const value = webLightTheme[key];
  if (value === undefined) throw new Error('Unknown Fluent token: ' + key);
  docTokens[key] = typeof value === 'string' && value.endsWith('px') ? parseFloat(value) : value;
}
await write('code.js', 'const fluentTheme = ' + JSON.stringify(docTokens, null, 2) + ';\n' + workItemUrl + '\n' + documentSource);
