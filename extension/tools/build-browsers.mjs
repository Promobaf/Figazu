import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from '../vendor/figma.js';
import { guide } from './guide.mjs';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.argv[2] || 'dist');
const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
const runtime = [
  'azure.js', 'card.js', 'confluence.js', 'figma-tab.js', 'figma.js', 'popup.css',
  'popup.html', 'popup.js', 'rich-text.js', 'send.js', 'source.js', ...Object.values(manifest.icons),
  'vendor/figma.js', 'vendor/Inter-Regular.woff2', 'vendor/Inter-SemiBold.woff2',
  'vendor/Inter-Bold.woff2', 'vendor/Inter-LICENSE.txt', 'vendor/THIRD-PARTY-NOTICES.txt'
];

function forBrowser(browser) {
  const config = structuredClone(manifest);
  if (browser === 'Chrome') return config;
  config.background = { scripts: ['figma-tab.js', 'send.js'] };
  // Both sources are loaded on demand through activeTab.
  delete config.content_scripts;
  config.permissions = ['activeTab', 'scripting', 'clipboardWrite'];
  if (browser === 'Firefox') {
    config.browser_specific_settings = { gecko: {
      id: 'figazu@figazu.local', strict_min_version: '142.0',
      data_collection_permissions: { required: ['websiteContent'] }
    } };
  }
  return config;
}

const files = {};
for (const name of runtime) files[name] = await readFile(join(source, name));
// Keep the exact HTML submitted to Mozilla inside the original 1.4.1 signing input.
// The signed distribution ZIP includes the new guide alongside the unmodified XPI.
async function browserGuide(browser) {
  if (browser !== 'Firefox' || manifest.version !== '1.4.1') return guide(browser);
  return (await readFile(join(source, 'tools', 'amo-1.4.1.html'), 'utf8'))
    .replace('src="icon48.png"', 'src="data:image/png;base64,' + files['icon48.png'].toString('base64') + '"')
    .replace('id="Safari" checked', 'id="Safari"').replace('id="Firefox"', 'id="Firefox" checked');
}
const fullGuide = guide();
await mkdir(output, { recursive: true });
await writeFile(join(output, 'Figazu-Install.html'), fullGuide);
const kit = { 'Figazu-Install.html': Buffer.from(fullGuide) };
const tool = name => readFile(join(source, 'tools', name));
const pack = entries => zipSync(entries, { level: 6, mtime: new Date(2020, 0, 1) });
for (const browser of ['Chrome', 'Firefox', 'Safari']) {
  const folder = join(output, 'Figazu-' + browser);
  const contents = {
    ...files,
    'manifest.json': Buffer.from(JSON.stringify(forBrowser(browser), null, 2) + '\n'),
    'install.html': Buffer.from(await browserGuide(browser))
  };
  if (browser === 'Chrome') contents['README.md'] = await readFile(join(source, 'README.md'));
  if (process.argv.includes('--with-pdf') && browser !== 'Firefox') {
    contents['Figazu-Install.pdf'] = await readFile(join(output, 'guides', browser + '.pdf'));
  }
  await mkdir(join(folder, 'vendor'), { recursive: true });
  for (const [name, data] of Object.entries(contents)) await writeFile(join(folder, name), data);
  const archive = pack(contents);
  await writeFile(folder + '.zip', archive);
  if (browser === 'Firefox') {
    // Reviewers rebuild the one generated library from pinned npm dependencies.
    const review = { 'README.md': await tool('review.md') };
    for (const name of ['package.json', 'package-lock.json', 'vendor-entry.mjs']) {
      review['tools/' + name] = await tool(name);
    }
    for (const [name, data] of Object.entries(contents)) {
      if (name !== 'vendor/figma.js') review['extension/' + name] = data;
    }
    kit['Firefox/Figazu-Firefox.zip'] = archive;
    kit['Firefox/Figazu-Firefox-Source.zip'] = pack(review);
  }
  if (browser === 'Safari') {
    for (const [name, data] of Object.entries(contents)) kit['Safari/Figazu-Safari/' + name] = data;
  }
  console.log(browser, manifest.version, Object.keys(contents).length, 'files');
}

kit['Release.html'] = Buffer.from((await tool('release.html')).toString('utf8').replaceAll('{{version}}', manifest.version));
for (const name of ['Create-project.command', 'Package-app.command']) {
  kit['Safari/' + name] = Buffer.from((await tool(name)).toString('utf8').replaceAll('\r\n', '\n'));
}
const signing = {};
for (const [name, data] of Object.entries(kit)) {
  const path = 'Figazu-Signing/' + name;
  signing[path] = name.endsWith('.command') ? [data, { os: 3, attrs: (0o100755 << 16) >>> 0 }] : data;
  await mkdir(dirname(join(output, path)), { recursive: true });
  await writeFile(join(output, path), data, { mode: name.endsWith('.command') ? 0o755 : 0o644 });
}
await writeFile(join(output, 'Figazu-Signing.zip'), pack(signing));
console.log('Signing kit', manifest.version, '· unsigned, local only');
