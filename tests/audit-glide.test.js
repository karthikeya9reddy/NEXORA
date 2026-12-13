'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const client = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const section = client.slice(client.indexOf('  function glidePosition('), client.indexOf('  const stopDocumentGlide ='));
const position = new Function(section + '; return glidePosition;')();

test('glide uses elapsed time, not display frame count', () => {
  for (const hz of [30, 60, 90, 120, 144]) {
    let x = 0;
    for (let i = 0; i < hz; i++) x = position(x, 1000, 1000 / hz);
    assert.ok(Math.abs(x - 1000 * (1 - Math.exp(-1000 / 175))) < 1e-8);
  }
  assert.ok(position(500, 0, 16) < 500);
  assert.equal(position(1, 8, 0), 1);
});

test('document glide preserves native interactions and scopes delegated navigation', () => {
  assert.match(section, /prefers-reduced-motion/);
  assert.match(section, /event\.ctrlKey/);
  assert.match(section, /event\.deltaMode/);
  assert.match(section, /overflowY/);
  assert.match(section, /touchstart/);
  assert.match(section, /player-layer/);
  assert.match(section, /event\.preventDefault/);
  assert.match(client, /closest\("a\[data-page\], button\[data-page\]"\)/);
  assert.doesNotMatch(client, /function folderParts\(/);
});

test('library timeout remains active while reading the body', () => {
  const part = client.slice(client.indexOf('async function fetchWithTimeout'), client.indexOf('async function loadLibrary'));
  assert.ok(part.indexOf('await response.json()') < part.indexOf('window.clearTimeout(timeout)'));
});

test('sidecar conversion uses bounded coalesced work and preview rebuild does not remove an output on cache miss', () => {
  assert.match(server, /withFfmpegSlot\(\(\) => convertSidecarToVtt/);
  const part = server.slice(server.indexOf('app.get("/api/preview"'), server.indexOf('/* -------------------- Runtime diagnostics'));
  assert.match(part, /if \(!previewJobs.has\(output\)\)/);
  assert.doesNotMatch(part, /rm\(output/);
});

test('generated route guard covers case and trailing slash variants', () => {
  const expression = server.match(/const expensive = (.+)\.test\(req.path\);/)[1];
  const regex = new Function('return ' + expression)();
  for (const p of ['/preview', '/Preview/', '/SUBTITLE', '/diagnostics/']) assert.ok(regex.test(p));
  assert.equal(regex.test('/stream'), false);
});
