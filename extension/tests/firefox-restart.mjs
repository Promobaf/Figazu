// Run with the paths to a release Firefox binary, geckodriver, and a Mozilla-signed XPI.
// The only browser profile used here is created inside a fresh test directory.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, mkdtemp, readFile, realpath } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { unzipSync } from '../vendor/figma.js';

const [binary, driver, xpi] = await Promise.all(process.argv.slice(2).map(p => realpath(p)));
if (!binary || !driver || !xpi) throw Error('Expected three paths: firefox geckodriver signed.xpi');
const bytes = await readFile(xpi);
const manifest = JSON.parse(new TextDecoder().decode(unzipSync(bytes)['manifest.json']));
const id = manifest.browser_specific_settings.gecko.id;
assert.equal(id, 'figazu@figazu.local');
const folder = resolve('.local/qa/firefox-persistence');
await mkdir(folder, { recursive: true });
const profile = await mkdtemp(join(folder, 'test-profile-'));
async function unusedPort() {
  const server = createServer();
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  await new Promise(ok => server.close(ok));
  return String(port);
}
const port = await unusedPort();
const marionette = await unusedPort();
const service = spawn(driver, ['--host', '127.0.0.1', '--port', port, '--marionette-port', marionette],
  { windowsHide: true, cwd: folder, stdio: ['ignore', 'inherit', 'inherit'] });
async function request(method, path, body) {
  const response = await fetch('http://127.0.0.1:' + port + path, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000)
  });
  const { value } = await response.json();
  if (!response.ok) throw Error(value.message);
  return value;
}
const options = { binary, args: ['-headless', '-no-remote', '-profile', profile],
  prefs: { 'xpinstall.signatures.required': true, 'browser.shell.checkDefaultBrowser': false } };
try {
  for (let i=0; i<80; i++) {
    if (service.exitCode !== null) throw Error('geckodriver stopped');
    if (await request('GET', '/status').catch(() => null)) break;
    await pause(125);
  }
  const ids = new Set();
  for (const phase of ['install', 'restart']) {
    const { sessionId, capabilities } = await request('POST', '/session', {
      capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': options } }
    });
    const session = '/session/' + sessionId;
    try {
      assert.equal(await realpath(capabilities['moz:profile']), await realpath(profile));
      ids.add(capabilities['moz:processID']);
      console.log(phase, capabilities.browserVersion, 'pid', capabilities['moz:processID']);
      if (phase === 'install') {
        const installed = await request('POST', session + '/moz/addon/install', { path: xpi, temporary: false });
        assert.equal(installed, id);
      }
      await request('GET', session + '/title');
    } finally {
      await request('DELETE', session);
    }
    const metadata = JSON.parse(await readFile(join(profile, 'extensions.json'), 'utf8'));
    const addon = metadata.addons.find(a => a.id === id);
    assert.ok(addon, 'Figazu was not stored in the dedicated test profile');
    const { active, version, userDisabled, appDisabled, signedState } = addon;
    console.log(phase, { active, version, userDisabled, appDisabled, signedState });
    assert.equal(version, manifest.version);
    assert.equal(active, true);
    assert.equal(appDisabled, false);
    assert.equal(userDisabled, false);
    assert.ok(signedState > 0);
    assert.ok((await readFile(join(profile, 'extensions', id + '.xpi'))).equals(bytes));
  }
  assert.equal(ids.size, 2, 'Expected distinct Firefox processes');
  console.log('PASS: signed Figazu was active after a full Firefox restart without reinstalling.');
} finally {
  service.kill();
}
