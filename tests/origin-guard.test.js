'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createAdmission, createCacheBudget, integerSetting, isInternalAsset } = require('../lib/origin-guard');

test('admission is bounded, independent by class and released exactly once', () => {
  const gate = createAdmission({ stream: 2, generated: 1 });
  const a = gate.acquire('stream'), b = gate.acquire('stream');
  assert.ok(a && b);
  assert.equal(gate.acquire('stream'), null);
  const c = gate.acquire('generated');
  assert.ok(c);
  a(); a();
  assert.deepEqual(gate.snapshot(), { stream: 1, generated: 1 });
  b(); c();
  assert.deepEqual(gate.snapshot(), { stream: 0, generated: 0 });
});

test('configuration accepts bounded integers only; internal asset path aliases are blocked', () => {
  assert.equal(integerSetting('2.5', 2, 1, 4), 2);
  assert.equal(integerSetting('4', 2, 1, 4), 4);
  for (const route of ['/previews/file.mp4', '/%70reviews/file.mp4', '/THUMBNAILS/x', '/a/../x', '/%ZZ']) assert.ok(isInternalAsset(route));
  assert.equal(isInternalAsset('/logo.png'), false);
});

test('cache quota removes only eligible generated files and refuses to evict leased files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexora-cache-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const old = path.join(root, 'a'.repeat(64) + '.jpg');
  const output = path.join(root, 'b'.repeat(64) + '.jpg');
  const temp = output + '.tmp-123-12345678.jpg';
  const personal = path.join(root, 'personal.txt');
  await fs.writeFile(old, Buffer.alloc(70));
  await fs.utimes(old, new Date(0), new Date(0));
  await fs.writeFile(temp, Buffer.alloc(60));
  await fs.writeFile(personal, 'retain');
  let leased = true;
  let clock = Date.now();
  const cache = createCacheBudget({ roots: [root], maxBytes: 100, maxFiles: 3,
    reserveBytes: 0, graceMs: 0, now: () => clock, protectedPath: p => leased && p === old });
  await assert.rejects(cache.publish(temp, output), /at capacity/);
  assert.equal((await fs.stat(old)).size, 70);
  leased = false;
  clock += 5001;
  await cache.publish(temp, output);
  await assert.rejects(fs.stat(old), { code: 'ENOENT' });
  assert.equal((await fs.stat(output)).size, 60);
  assert.equal(await fs.readFile(personal, 'utf8'), 'retain');
  await assert.rejects(cache.publish(personal, output), /Invalid cache publication/);
});
