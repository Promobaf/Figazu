// Package the original AMO download after testing it with tests/firefox-restart.mjs.
// These comparisons check the contents. Firefox verifies the actual signature.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { unzipSync, zipSync } from '../vendor/figma.js';
import { guide } from './guide.mjs';

const dist = resolve(process.argv[2] || 'dist');
const xpi = await readFile(join(dist, 'Figazu-Firefox.xpi'));
const actual = unzipSync(xpi);
const original = unzipSync(await readFile(join(dist, 'Figazu-Signing/Firefox/Figazu-Firefox.zip')));
const manifest = files => JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'));
const { version, browser_specific_settings } = manifest(original);
assert.equal(browser_specific_settings.gecko.id, 'figazu@figazu.local');
assert.deepEqual(manifest(actual), manifest(original), 'The signed version must match the submitted manifest');
for (const [name, data] of Object.entries(original)) {
  if (name !== 'manifest.json') assert.deepEqual(actual[name], data, name);
}
for (const name of Object.keys(actual)) {
  assert.ok(Object.hasOwn(original, name) || /^META-INF\/[a-zA-Z0-9._-]+$/.test(name), name);
}
assert.ok(actual['META-INF/mozilla.rsa']?.length, 'Missing Mozilla signature metadata');
const contents = {
  'Figazu-Firefox.xpi': [xpi, { level: 0 }],
  'Figazu-Install.html': Buffer.from(guide('Firefox'))
};
if (process.argv.includes('--with-pdf')) {
  contents['Figazu-Install.pdf'] = await readFile(join(dist, 'guides/Firefox.pdf'));
}
const bundle = zipSync(contents, { mtime: new Date(2020, 0, 1) });
const filename = join(dist, 'Figazu-Firefox-' + version + '-signed.zip');
await writeFile(filename, bundle);
assert.ok(xpi.equals(unzipSync(await readFile(filename))['Figazu-Firefox.xpi']));
console.log(filename);
