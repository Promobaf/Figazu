// Run from the repository root with npm run build:release. Only these files are distributed.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { zipSync, unzipSync } from '../vendor/figma.js';
import { guide } from './guide.mjs';

const dist = resolve('dist');
const { version } = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const dest = join(dist, 'release-' + version);
await mkdir(dest, {recursive:true});

const checksums = [];
async function publishFile(name, bytes) {
  await writeFile(join(dest, name), bytes);
  checksums.push(createHash('sha256').update(bytes).digest('hex') + '  ' + name);
}

const xpi = await readFile(join(dist, 'Figazu-Firefox.xpi'));
const plugin = {
  'README.md': await readFile('docs/figma.md'),
  'Figazu-Install.html': Buffer.from(guide('Figma')),
  'Figazu-Install.pdf': await readFile(join(dist, 'guides/Figma.pdf'))
};
for (const file of ['code.js','manifest.json','ui.html','bookmark.html','THIRD-PARTY-NOTICES.txt']) {
  plugin[file] = await readFile(file);
}
const pluginZip = zipSync(plugin, {level:6, mtime:new Date(2020,0,1)});
for (const name of ['Figazu.zip','Figazu-Figma.zip']) await writeFile(join(dist,name), pluginZip);

for (const platform of ['Chrome','Firefox','Safari','Figma']) {
  const suffix = platform === 'Firefox' ? '-' + version + '-signed' : '';
  const name = 'Figazu-' + platform + suffix + '.zip';
  const archive = await readFile(join(dist, name));
  const contents = unzipSync(archive);
  const pdf = await readFile(join(dist, 'guides', platform + '.pdf'));
  assert.ok(pdf.subarray(0,5).toString() === '%PDF-' && pdf.equals(contents['Figazu-Install.pdf']), name);
  assert.ok(Buffer.from(guide(platform)).equals(contents['install.html'] ?? contents['Figazu-Install.html']), name);
  if (platform === 'Firefox') assert.ok(xpi.equals(contents['Figazu-Firefox.xpi']));
  await publishFile(name, archive);
  console.log(name, '·', platform, 'HTML + PDF');
}
await publishFile('Figazu-Firefox.xpi', xpi);
await publishFile('Figazu-Install.pdf', await readFile(join(dist, 'Figazu-Install.pdf')));
await writeFile(join(dest,'SHA256SUMS.txt'),checksums.sort().join('\n') + '\n');
console.log(dest);
