// Run after node extension/tools/build-browsers.mjs from the project root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync } from '../vendor/figma.js';
import { guide, platforms } from '../tools/guide.mjs';

const decode = bytes => Buffer.from(bytes).toString('utf8');
const kit = unzipSync(await readFile('dist/Figazu-Signing.zip'));
const entry = path => kit['Figazu-Signing/' + path];
const firefox = unzipSync(entry('Firefox/Figazu-Firefox.zip'));
const safari = unzipSync(await readFile('dist/Figazu-Safari.zip'));

test('Firefox review archive contains matching sources and a pinned build for the generated bundle', async () => {
  const config = JSON.parse(decode(firefox['manifest.json']));
  assert.equal(config.browser_specific_settings.gecko.id, 'figazu@figazu.local');
  assert.deepEqual(Buffer.from(entry('Firefox/Figazu-Firefox.zip')), await readFile('dist/Figazu-Firefox.zip'));
  const source = unzipSync(entry('Firefox/Figazu-Firefox-Source.zip'));
  const expected = ['README.md', 'tools/vendor-entry.mjs', 'tools/package.json', 'tools/package-lock.json'];
  for (const [path, content] of Object.entries(firefox)) {
    if (path === 'vendor/figma.js') continue;
    expected.push('extension/' + path);
    assert.deepEqual(source['extension/' + path], content, path);
  }
  assert.deepEqual(Object.keys(source).sort(), expected.sort());
  assert.ok(JSON.parse(decode(source['tools/package.json'])).scripts['build:review']);
});

test('Mac kit includes the exact Safari resources, LF scripts and no generated projects or keys', () => {
  const expected = ['Release.html', 'Figazu-Install.html', 'Firefox/Figazu-Firefox.zip',
    'Firefox/Figazu-Firefox-Source.zip', 'Safari/Create-project.command', 'Safari/Package-app.command'];
  for (const [path, content] of Object.entries(safari)) {
    const name = 'Safari/Figazu-Safari/' + path;
    expected.push(name);
    assert.ok(entry(name) && Buffer.from(entry(name)).equals(content), name);
  }
  assert.deepEqual(Object.keys(kit).sort(), expected.map(name => 'Figazu-Signing/' + name).sort());
  for (const path of expected.filter(name => name.endsWith('.command'))) {
    const script = decode(entry(path));
    assert.match(script, /^#!\/bin\/bash\n/);
    assert.doesNotMatch(script, /\r/);
  }
});

test('the two packages and instructions refer to the same release', async () => {
  const { version } = JSON.parse(decode(safari['manifest.json']));
  assert.equal(version, JSON.parse(decode(firefox['manifest.json'])).version);
  assert.ok(decode(entry('Release.html')).includes(version));
  assert.deepEqual(Buffer.from(entry('Figazu-Install.html')), await readFile('dist/Figazu-Install.html'));
  assert.ok(decode(entry('Release.html')).includes('Figazu-Mac.zip'));
  for (const path of ['Release.html', 'Figazu-Install.html']) assert.ok(decode(entry(path)).includes('Figazu-Firefox.xpi'));
  assert.ok(decode(entry('Figazu-Install.html')).includes('Figazu-Safari.zip'));
});

test('each installation guide opens on its own three illustrated steps and works offline', async () => {
  for (const id of platforms) {
    const html = guide(id);
    assert.ok(html.includes('id="' + id + '" checked'));
    assert.equal(html.match(/ checked>/g)?.length, 1);
    const article = html.split('<article class="' + id.toLowerCase() + '">')[1].split('</article>')[0];
    assert.equal(article.match(/<figure role="img" aria-label="[^"]+">/g)?.length, 3);
    assert.doesNotMatch(html, /<script|<link |src="https?:|url\(["']?https?:/);
  }
  assert.equal(decode(safari['install.html']), guide('Safari'));
  assert.equal(await readFile('dist/Figazu-Chrome/install.html', 'utf8'), guide('Chrome'));
  assert.equal(await readFile('extension/install.html', 'utf8'), guide('Chrome'));
});
